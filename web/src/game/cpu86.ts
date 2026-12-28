export const MEMORY_SIZE = 1 << 20;

const CF = 0x001;
const PF = 0x004;
const AF = 0x010;
const ZF = 0x040;
const SF = 0x080;
const IF = 0x200;
const DF = 0x400;
const OF = 0x800;

const AX = 0;
const CX = 1;
const DX = 2;
const BX = 3;
const SP = 4;
const BP = 5;
const SI = 6;
const DI = 7;

const ES = 0;
const CS = 1;
const SS = 2;
const DS = 3;

export type Hook = (cpu: Cpu) => void;

export class CpuError extends Error {}

interface Operand {
  register: boolean;
  index: number;
  segment: number;
  offset: number;
}

const parity = (value: number): boolean => {
  let bits = value & 0xff;
  bits ^= bits >> 4;
  bits ^= bits >> 2;
  bits ^= bits >> 1;
  return (bits & 1) === 0;
};

export class Cpu {
  readonly memory = new Uint8Array(MEMORY_SIZE);
  readonly r = new Uint16Array(8);
  readonly s = new Uint16Array(4);
  ip = 0;
  flags = 0x0002;
  halted = false;
  waiting = false;
  steps = 0;
  readonly hooks = new Map<number, Hook>();
  readonly watches = new Map<number, Hook>();
  readonly landings = new Map<number, Hook>();
  interrupt: ((cpu: Cpu, number: number) => void) | undefined;
  ports: { read: (port: number, wide: boolean) => number; write: (port: number, value: number, wide: boolean) => void } | undefined;
  private prefixSegment = -1;
  private repeat = 0;
  private instructionStart = 0;

  physical(segment: number, offset: number): number {
    return ((segment << 4) + (offset & 0xffff)) & (MEMORY_SIZE - 1);
  }

  read8(segment: number, offset: number): number {
    return this.memory[this.physical(segment, offset)];
  }

  read16(segment: number, offset: number): number {
    return this.read8(segment, offset) | (this.read8(segment, offset + 1) << 8);
  }

  write8(segment: number, offset: number, value: number): void {
    this.memory[this.physical(segment, offset)] = value & 0xff;
  }

  write16(segment: number, offset: number, value: number): void {
    this.write8(segment, offset, value);
    this.write8(segment, offset + 1, value >> 8);
  }

  push(value: number): void {
    this.r[SP] = (this.r[SP] - 2) & 0xffff;
    this.write16(this.s[SS], this.r[SP], value);
  }

  pop(): number {
    const value = this.read16(this.s[SS], this.r[SP]);
    this.r[SP] = (this.r[SP] + 2) & 0xffff;
    return value;
  }

  argument(index: number): number {
    return this.read16(this.s[SS], this.r[SP] + 2 * index);
  }

  farArgument(index: number): number {
    const pushedSegment = this.read8(this.s[CS], (this.ip - 4) & 0xffff) === 0x0e && this.argument(0) === this.s[CS];
    if (!pushedSegment) return this.argument(index);
    const value = this.argument(index + 1);
    this.r[SP] = (this.r[SP] + 2) & 0xffff;
    return value;
  }

  private fetch8(): number {
    const value = this.read8(this.s[CS], this.ip);
    this.ip = (this.ip + 1) & 0xffff;
    return value;
  }

  private fetch16(): number {
    const low = this.fetch8();
    return low | (this.fetch8() << 8);
  }

  private flag(mask: number): boolean {
    return (this.flags & mask) !== 0;
  }

  private setFlag(mask: number, on: boolean): void {
    this.flags = on ? this.flags | mask : this.flags & ~mask;
  }

  private setResultFlags(result: number, wide: boolean): void {
    const mask = wide ? 0xffff : 0xff;
    const top = wide ? 0x8000 : 0x80;
    this.setFlag(ZF, (result & mask) === 0);
    this.setFlag(SF, (result & top) !== 0);
    this.setFlag(PF, parity(result));
  }

  private effective(mod: number, rm: number): Operand {
    let offset: number;
    let segment = this.s[DS];
    if (mod === 0 && rm === 6) offset = this.fetch16();
    else {
      switch (rm) {
        case 0:
          offset = this.r[BX] + this.r[SI];
          break;
        case 1:
          offset = this.r[BX] + this.r[DI];
          break;
        case 2:
          offset = this.r[BP] + this.r[SI];
          segment = this.s[SS];
          break;
        case 3:
          offset = this.r[BP] + this.r[DI];
          segment = this.s[SS];
          break;
        case 4:
          offset = this.r[SI];
          break;
        case 5:
          offset = this.r[DI];
          break;
        case 6:
          offset = this.r[BP];
          segment = this.s[SS];
          break;
        default:
          offset = this.r[BX];
      }
      if (mod === 1) offset += (this.fetch8() << 24) >> 24;
      else if (mod === 2) offset += this.fetch16();
    }
    if (this.prefixSegment >= 0) segment = this.s[this.prefixSegment];
    return { register: false, index: 0, segment, offset: offset & 0xffff };
  }

  private decodeModRM(): { mod: number; reg: number; operand: Operand } {
    const byte = this.fetch8();
    const mod = byte >> 6;
    const reg = (byte >> 3) & 7;
    const rm = byte & 7;
    const operand: Operand = mod === 3 ? { register: true, index: rm, segment: 0, offset: 0 } : this.effective(mod, rm);
    return { mod, reg, operand };
  }

  private reg8(index: number): number {
    return index < 4 ? this.r[index] & 0xff : this.r[index - 4] >> 8;
  }

  private setReg8(index: number, value: number): void {
    if (index < 4) this.r[index] = (this.r[index] & 0xff00) | (value & 0xff);
    else this.r[index - 4] = (this.r[index - 4] & 0x00ff) | ((value & 0xff) << 8);
  }

  private load(operand: Operand, wide: boolean): number {
    if (operand.register) return wide ? this.r[operand.index] : this.reg8(operand.index);
    return wide ? this.read16(operand.segment, operand.offset) : this.read8(operand.segment, operand.offset);
  }

  private store(operand: Operand, wide: boolean, value: number): void {
    if (operand.register) {
      if (wide) this.r[operand.index] = value;
      else this.setReg8(operand.index, value);
    } else if (wide) this.write16(operand.segment, operand.offset, value);
    else this.write8(operand.segment, operand.offset, value);
  }

  private alu(operation: number, a: number, b: number, wide: boolean): number {
    const mask = wide ? 0xffff : 0xff;
    const top = wide ? 0x8000 : 0x80;
    let result: number;
    switch (operation) {
      case 0:
      case 2: {
        const carry = operation === 2 && this.flag(CF) ? 1 : 0;
        result = a + b + carry;
        this.setFlag(CF, result > mask);
        this.setFlag(AF, ((a ^ b ^ result) & 0x10) !== 0);
        this.setFlag(OF, ((a ^ result) & (b ^ result) & top) !== 0);
        break;
      }
      case 1:
        result = a | b;
        this.setFlag(CF, false);
        this.setFlag(OF, false);
        break;
      case 4:
        result = a & b;
        this.setFlag(CF, false);
        this.setFlag(OF, false);
        break;
      case 6:
        result = a ^ b;
        this.setFlag(CF, false);
        this.setFlag(OF, false);
        break;
      default: {
        const borrow = operation === 3 && this.flag(CF) ? 1 : 0;
        result = a - b - borrow;
        this.setFlag(CF, result < 0);
        this.setFlag(AF, ((a ^ b ^ result) & 0x10) !== 0);
        this.setFlag(OF, ((a ^ b) & (a ^ result) & top) !== 0);
      }
    }
    this.setResultFlags(result, wide);
    return result & mask;
  }

  private incdec(value: number, wide: boolean, up: boolean): number {
    const carry = this.flag(CF);
    const result = this.alu(up ? 0 : 5, value, 1, wide);
    this.setFlag(CF, carry);
    return result;
  }

  private shift(operation: number, value: number, count: number, wide: boolean): number {
    const mask = wide ? 0xffff : 0xff;
    const top = wide ? 0x8000 : 0x80;
    let result = value & mask;
    for (let n = 0; n < count; n++) {
      const carry = this.flag(CF) ? 1 : 0;
      switch (operation) {
        case 0: {
          const out = (result & top) !== 0;
          result = ((result << 1) | (out ? 1 : 0)) & mask;
          this.setFlag(CF, out);
          break;
        }
        case 1: {
          const out = (result & 1) !== 0;
          result = (result >> 1) | (out ? top : 0);
          this.setFlag(CF, out);
          break;
        }
        case 2: {
          const out = (result & top) !== 0;
          result = ((result << 1) | carry) & mask;
          this.setFlag(CF, out);
          break;
        }
        case 3: {
          const out = (result & 1) !== 0;
          result = (result >> 1) | (carry ? top : 0);
          this.setFlag(CF, out);
          break;
        }
        case 5: {
          this.setFlag(CF, (result & 1) !== 0);
          result >>= 1;
          break;
        }
        case 7: {
          this.setFlag(CF, (result & 1) !== 0);
          result = (result >> 1) | (result & top);
          break;
        }
        default: {
          this.setFlag(CF, (result & top) !== 0);
          result = (result << 1) & mask;
        }
      }
    }
    if (count > 0) {
      if (operation >= 4) this.setResultFlags(result, wide);
      if (count === 1) {
        const topNow = (result & top) !== 0;
        if (operation === 0 || operation === 2 || operation === 4 || operation === 6) this.setFlag(OF, topNow !== this.flag(CF));
        else if (operation === 1 || operation === 3) this.setFlag(OF, topNow !== ((result & (top >> 1)) !== 0));
        else if (operation === 5) this.setFlag(OF, (value & top) !== 0);
        else this.setFlag(OF, false);
      }
    }
    return result;
  }

  private condition(code: number): boolean {
    let result: boolean;
    switch (code >> 1) {
      case 0:
        result = this.flag(OF);
        break;
      case 1:
        result = this.flag(CF);
        break;
      case 2:
        result = this.flag(ZF);
        break;
      case 3:
        result = this.flag(CF) || this.flag(ZF);
        break;
      case 4:
        result = this.flag(SF);
        break;
      case 5:
        result = this.flag(PF);
        break;
      case 6:
        result = this.flag(SF) !== this.flag(OF);
        break;
      default:
        result = this.flag(ZF) || this.flag(SF) !== this.flag(OF);
    }
    return (code & 1) === 1 ? !result : result;
  }

  private jump(condition: boolean, displacement: number): void {
    if (condition) this.ip = (this.ip + displacement) & 0xffff;
  }

  private farCall(segment: number, offset: number): void {
    const target = this.physical(segment, offset);
    this.watches.get(target)?.(this);
    const hook = this.hooks.get(target);
    if (hook) {
      hook(this);
      return;
    }
    this.push(this.s[CS]);
    this.push(this.ip);
    this.s[CS] = segment;
    this.ip = offset;
  }

  private nearCall(target: number): void {
    const physical = this.physical(this.s[CS], target);
    this.watches.get(physical)?.(this);
    const hook = this.hooks.get(physical);
    if (hook) {
      hook(this);
      return;
    }
    this.push(this.ip);
    this.ip = target;
  }

  private stringStep(opcode: number): void {
    const wide = (opcode & 1) === 1;
    const delta = (wide ? 2 : 1) * (this.flag(DF) ? -1 : 1);
    const source = this.prefixSegment >= 0 ? this.s[this.prefixSegment] : this.s[DS];
    const base = opcode & 0xfe;
    const once = (): boolean => {
      switch (base) {
        case 0xa4: {
          const value = wide ? this.read16(source, this.r[SI]) : this.read8(source, this.r[SI]);
          if (wide) this.write16(this.s[ES], this.r[DI], value);
          else this.write8(this.s[ES], this.r[DI], value);
          this.r[SI] += delta;
          this.r[DI] += delta;
          return false;
        }
        case 0xa6: {
          const a = wide ? this.read16(source, this.r[SI]) : this.read8(source, this.r[SI]);
          const b = wide ? this.read16(this.s[ES], this.r[DI]) : this.read8(this.s[ES], this.r[DI]);
          this.alu(7, a, b, wide);
          this.r[SI] += delta;
          this.r[DI] += delta;
          return true;
        }
        case 0xaa:
          if (wide) this.write16(this.s[ES], this.r[DI], this.r[AX]);
          else this.write8(this.s[ES], this.r[DI], this.r[AX]);
          this.r[DI] += delta;
          return false;
        case 0xac:
          if (wide) this.r[AX] = this.read16(source, this.r[SI]);
          else this.setReg8(0, this.read8(source, this.r[SI]));
          this.r[SI] += delta;
          return false;
        default: {
          const b = wide ? this.read16(this.s[ES], this.r[DI]) : this.read8(this.s[ES], this.r[DI]);
          this.alu(7, wide ? this.r[AX] : this.r[AX] & 0xff, b, wide);
          this.r[DI] += delta;
          return true;
        }
      }
    };
    if (this.repeat === 0) {
      once();
      return;
    }
    const compares = base === 0xa6 || base === 0xae;
    while (this.r[CX] !== 0) {
      const tested = once();
      this.r[CX] -= 1;
      if (compares && tested && this.flag(ZF) !== (this.repeat === 0xf3)) break;
    }
  }

  step(): void {
    if (this.landings.size > 0) {
      const at = this.physical(this.s[CS], this.ip);
      const landing = this.landings.get(at);
      if (landing) {
        this.landings.delete(at);
        landing(this);
      }
    }
    this.steps++;
    this.prefixSegment = -1;
    this.repeat = 0;
    const start = this.ip;
    this.instructionStart = start;
    let opcode = this.fetch8();
    for (;;) {
      if (opcode === 0x26 || opcode === 0x2e || opcode === 0x36 || opcode === 0x3e) this.prefixSegment = (opcode >> 3) & 3;
      else if (opcode === 0xf2 || opcode === 0xf3) this.repeat = opcode;
      else break;
      opcode = this.fetch8();
    }
    if (opcode < 0x40 && (opcode & 7) < 6) {
      const operation = opcode >> 3;
      const wide = (opcode & 1) === 1;
      const form = opcode & 7;
      if (form >= 4) {
        const a = wide ? this.r[AX] : this.reg8(0);
        const b = wide ? this.fetch16() : this.fetch8();
        const result = this.alu(operation, a, b, wide);
        if (operation !== 7) {
          if (wide) this.r[AX] = result;
          else this.setReg8(0, result);
        }
        return;
      }
      const { reg, operand } = this.decodeModRM();
      const toRegister = form >= 2;
      const rm = this.load(operand, wide);
      const gr = wide ? this.r[reg] : this.reg8(reg);
      const result = toRegister ? this.alu(operation, gr, rm, wide) : this.alu(operation, rm, gr, wide);
      if (operation === 7) return;
      if (toRegister) {
        if (wide) this.r[reg] = result;
        else this.setReg8(reg, result);
      } else this.store(operand, wide, result);
      return;
    }
    if (opcode >= 0x40 && opcode < 0x48) {
      this.r[opcode & 7] = this.incdec(this.r[opcode & 7], true, true);
      return;
    }
    if (opcode >= 0x48 && opcode < 0x50) {
      this.r[opcode & 7] = this.incdec(this.r[opcode & 7], true, false);
      return;
    }
    if (opcode >= 0x50 && opcode < 0x58) {
      const index = opcode & 7;
      this.push(index === SP ? (this.r[SP] - 2) & 0xffff : this.r[index]);
      return;
    }
    if (opcode >= 0x58 && opcode < 0x60) {
      this.r[opcode & 7] = this.pop();
      return;
    }
    if (opcode >= 0x70 && opcode < 0x80) {
      const displacement = (this.fetch8() << 24) >> 24;
      this.jump(this.condition(opcode & 15), displacement);
      return;
    }
    if (opcode >= 0x91 && opcode <= 0x97) {
      const other = this.r[opcode & 7];
      this.r[opcode & 7] = this.r[AX];
      this.r[AX] = other;
      return;
    }
    if (opcode >= 0xb0 && opcode < 0xb8) {
      this.setReg8(opcode & 7, this.fetch8());
      return;
    }
    if (opcode >= 0xb8 && opcode < 0xc0) {
      this.r[opcode & 7] = this.fetch16();
      return;
    }
    switch (opcode) {
      case 0x06:
      case 0x0e:
      case 0x16:
      case 0x1e:
        this.push(this.s[(opcode >> 3) & 3]);
        return;
      case 0x07:
      case 0x17:
      case 0x1f:
        this.s[(opcode >> 3) & 3] = this.pop();
        return;
      case 0x80:
      case 0x81:
      case 0x82:
      case 0x83: {
        const wide = opcode === 0x81 || opcode === 0x83;
        const { reg, operand } = this.decodeModRM();
        const value = this.load(operand, wide);
        let immediate: number;
        if (opcode === 0x81) immediate = this.fetch16();
        else if (opcode === 0x83) immediate = ((this.fetch8() << 24) >> 24) & 0xffff;
        else immediate = this.fetch8();
        const result = this.alu(reg, value, immediate, wide);
        if (reg !== 7) this.store(operand, wide, result);
        return;
      }
      case 0x84:
      case 0x85: {
        const wide = opcode === 0x85;
        const { reg, operand } = this.decodeModRM();
        this.alu(4, this.load(operand, wide), wide ? this.r[reg] : this.reg8(reg), wide);
        return;
      }
      case 0x86:
      case 0x87: {
        const wide = opcode === 0x87;
        const { reg, operand } = this.decodeModRM();
        const memory = this.load(operand, wide);
        const register = wide ? this.r[reg] : this.reg8(reg);
        this.store(operand, wide, register);
        if (wide) this.r[reg] = memory;
        else this.setReg8(reg, memory);
        return;
      }
      case 0x88:
      case 0x89: {
        const wide = opcode === 0x89;
        const { reg, operand } = this.decodeModRM();
        this.store(operand, wide, wide ? this.r[reg] : this.reg8(reg));
        return;
      }
      case 0x8a:
      case 0x8b: {
        const wide = opcode === 0x8b;
        const { reg, operand } = this.decodeModRM();
        const value = this.load(operand, wide);
        if (wide) this.r[reg] = value;
        else this.setReg8(reg, value);
        return;
      }
      case 0x8c: {
        const { reg, operand } = this.decodeModRM();
        this.store(operand, true, this.s[reg & 3]);
        return;
      }
      case 0x8e: {
        const { reg, operand } = this.decodeModRM();
        this.s[reg & 3] = this.load(operand, true);
        return;
      }
      case 0x8d: {
        const { reg, operand } = this.decodeModRM();
        this.r[reg] = operand.offset;
        return;
      }
      case 0x8f: {
        const { operand } = this.decodeModRM();
        const value = this.pop();
        this.store(operand, true, value);
        return;
      }
      case 0x90:
        return;
      case 0x98:
        this.r[AX] = (this.r[AX] & 0x80) !== 0 ? this.r[AX] | 0xff00 : this.r[AX] & 0x00ff;
        return;
      case 0x99:
        this.r[DX] = (this.r[AX] & 0x8000) !== 0 ? 0xffff : 0;
        return;
      case 0x9a: {
        const offset = this.fetch16();
        const segment = this.fetch16();
        this.farCall(segment, offset);
        return;
      }
      case 0x9b:
        return;
      case 0x9c:
        this.push(this.flags);
        return;
      case 0x9d:
        this.flags = (this.pop() & 0x0fd5) | 0x0002;
        return;
      case 0x9e:
        this.flags = (this.flags & 0xff00) | ((this.r[AX] >> 8) & 0xd5) | 0x0002;
        return;
      case 0x9f:
        this.r[AX] = (this.r[AX] & 0x00ff) | ((this.flags & 0xd7) << 8) | 0x0200;
        return;
      case 0xa0:
        this.setReg8(0, this.read8(this.prefixSegment >= 0 ? this.s[this.prefixSegment] : this.s[DS], this.fetch16()));
        return;
      case 0xa1:
        this.r[AX] = this.read16(this.prefixSegment >= 0 ? this.s[this.prefixSegment] : this.s[DS], this.fetch16());
        return;
      case 0xa2:
        this.write8(this.prefixSegment >= 0 ? this.s[this.prefixSegment] : this.s[DS], this.fetch16(), this.r[AX]);
        return;
      case 0xa3:
        this.write16(this.prefixSegment >= 0 ? this.s[this.prefixSegment] : this.s[DS], this.fetch16(), this.r[AX]);
        return;
      case 0xa4:
      case 0xa5:
      case 0xa6:
      case 0xa7:
      case 0xaa:
      case 0xab:
      case 0xac:
      case 0xad:
      case 0xae:
      case 0xaf:
        this.stringStep(opcode);
        return;
      case 0xa8:
        this.alu(4, this.r[AX] & 0xff, this.fetch8(), false);
        return;
      case 0xa9:
        this.alu(4, this.r[AX], this.fetch16(), true);
        return;
      case 0xc2: {
        const count = this.fetch16();
        this.ip = this.pop();
        this.r[SP] += count;
        return;
      }
      case 0xc3:
        this.ip = this.pop();
        return;
      case 0xc4:
      case 0xc5: {
        const { reg, operand } = this.decodeModRM();
        this.r[reg] = this.read16(operand.segment, operand.offset);
        this.s[opcode === 0xc4 ? ES : DS] = this.read16(operand.segment, operand.offset + 2);
        return;
      }
      case 0xc6:
      case 0xc7: {
        const wide = opcode === 0xc7;
        const { operand } = this.decodeModRM();
        this.store(operand, wide, wide ? this.fetch16() : this.fetch8());
        return;
      }
      case 0xca:
      case 0xcb: {
        const count = opcode === 0xca ? this.fetch16() : 0;
        this.ip = this.pop();
        this.s[CS] = this.pop();
        this.r[SP] += count;
        return;
      }
      case 0xcd: {
        const number = this.fetch8();
        if (!this.interrupt) throw new CpuError(`Interrupt 0x${number.toString(16)} at ${this.s[CS].toString(16)}:${start.toString(16)}`);
        this.interrupt(this, number);
        return;
      }
      case 0xd0:
      case 0xd1:
      case 0xd2:
      case 0xd3: {
        const wide = (opcode & 1) === 1;
        const { reg, operand } = this.decodeModRM();
        const count = opcode < 0xd2 ? 1 : this.r[CX] & 0xff;
        this.store(operand, wide, this.shift(reg, this.load(operand, wide), count, wide));
        return;
      }
      case 0xd7:
        this.setReg8(0, this.read8(this.prefixSegment >= 0 ? this.s[this.prefixSegment] : this.s[DS], this.r[BX] + (this.r[AX] & 0xff)));
        return;
      case 0xe0:
      case 0xe1:
      case 0xe2: {
        const displacement = (this.fetch8() << 24) >> 24;
        this.r[CX] -= 1;
        const take = this.r[CX] !== 0 && (opcode === 0xe2 || this.flag(ZF) === (opcode === 0xe1));
        this.jump(take, displacement);
        return;
      }
      case 0xe3: {
        const displacement = (this.fetch8() << 24) >> 24;
        this.jump(this.r[CX] === 0, displacement);
        return;
      }
      case 0xe8: {
        const displacement = this.fetch16();
        this.nearCall((this.ip + displacement) & 0xffff);
        return;
      }
      case 0xe9: {
        const displacement = this.fetch16();
        this.ip = (this.ip + displacement) & 0xffff;
        return;
      }
      case 0xea: {
        const offset = this.fetch16();
        this.s[CS] = this.fetch16();
        this.ip = offset;
        return;
      }
      case 0xeb: {
        const displacement = (this.fetch8() << 24) >> 24;
        if (displacement === -2) this.halted = true;
        this.jump(true, displacement);
        return;
      }
      case 0xec:
        this.setReg8(0, this.ports ? this.ports.read(this.r[DX], false) : 0);
        return;
      case 0xed:
        this.r[AX] = this.ports ? this.ports.read(this.r[DX], true) : 0;
        return;
      case 0xee:
        this.ports?.write(this.r[DX], this.r[AX] & 0xff, false);
        return;
      case 0xef:
        this.ports?.write(this.r[DX], this.r[AX], true);
        return;
      case 0xf4:
        this.halted = true;
        return;
      case 0xf5:
        this.setFlag(CF, !this.flag(CF));
        return;
      case 0xf8:
        this.setFlag(CF, false);
        return;
      case 0xf9:
        this.setFlag(CF, true);
        return;
      case 0xfa:
        this.setFlag(IF, false);
        return;
      case 0xfb:
        this.setFlag(IF, true);
        return;
      case 0xfc:
        this.setFlag(DF, false);
        return;
      case 0xfd:
        this.setFlag(DF, true);
        return;
      case 0xf6:
      case 0xf7:
        this.group3(opcode === 0xf7);
        return;
      case 0xfe:
      case 0xff:
        this.group5(opcode === 0xff, start);
        return;
      default:
        throw new CpuError(`Unknown opcode 0x${opcode.toString(16)} at ${this.s[CS].toString(16)}:${start.toString(16)}`);
    }
  }

  private group3(wide: boolean): void {
    const { reg, operand } = this.decodeModRM();
    const value = this.load(operand, wide);
    switch (reg) {
      case 0:
      case 1:
        this.alu(4, value, wide ? this.fetch16() : this.fetch8(), wide);
        return;
      case 2:
        this.store(operand, wide, ~value);
        return;
      case 3: {
        const result = this.alu(5, 0, value, wide);
        this.store(operand, wide, result);
        this.setFlag(CF, value !== 0);
        return;
      }
      case 4:
      case 5: {
        if (wide) {
          const a = reg === 5 ? (this.r[AX] << 16) >> 16 : this.r[AX];
          const b = reg === 5 ? (value << 16) >> 16 : value;
          const product = a * b;
          this.r[AX] = product & 0xffff;
          this.r[DX] = (product >> 16) & 0xffff;
          const overflow = reg === 5 ? product !== (product << 16) >> 16 : this.r[DX] !== 0;
          this.setFlag(CF, overflow);
          this.setFlag(OF, overflow);
        } else {
          const low = this.r[AX] & 0xff;
          const a = reg === 5 ? (low << 24) >> 24 : low;
          const b = reg === 5 ? (value << 24) >> 24 : value;
          const product = a * b;
          this.r[AX] = product & 0xffff;
          const overflow = reg === 5 ? product !== (product << 24) >> 24 : (this.r[AX] & 0xff00) !== 0;
          this.setFlag(CF, overflow);
          this.setFlag(OF, overflow);
        }
        return;
      }
      default: {
        if (value === 0) throw new CpuError('Division by zero');
        if (wide) {
          const dividend = reg === 7 ? (this.r[DX] << 16) | this.r[AX] : this.r[DX] * 0x10000 + this.r[AX];
          const divisor = reg === 7 ? (value << 16) >> 16 : value;
          const quotient = Math.trunc(dividend / divisor);
          this.r[AX] = quotient & 0xffff;
          this.r[DX] = (dividend - quotient * divisor) & 0xffff;
        } else {
          const dividend = reg === 7 ? (this.r[AX] << 16) >> 16 : this.r[AX];
          const divisor = reg === 7 ? (value << 24) >> 24 : value;
          const quotient = Math.trunc(dividend / divisor);
          this.r[AX] = (quotient & 0xff) | (((dividend - quotient * divisor) & 0xff) << 8);
        }
      }
    }
  }

  private group5(wide: boolean, start: number): void {
    const { reg, operand } = this.decodeModRM();
    switch (reg) {
      case 0:
        this.store(operand, wide, this.incdec(this.load(operand, wide), wide, true));
        return;
      case 1:
        this.store(operand, wide, this.incdec(this.load(operand, wide), wide, false));
        return;
      case 2:
        this.nearCall(this.load(operand, true));
        return;
      case 3: {
        const offset = this.read16(operand.segment, operand.offset);
        const segment = this.read16(operand.segment, operand.offset + 2);
        this.farCall(segment, offset);
        return;
      }
      case 4:
        this.ip = this.load(operand, true);
        return;
      case 5:
        this.ip = this.read16(operand.segment, operand.offset);
        this.s[CS] = this.read16(operand.segment, operand.offset + 2);
        return;
      case 6: {
        const value = this.load(operand, true);
        this.push(value);
        return;
      }
      default:
        throw new CpuError(`Unknown group 5 form at ${this.s[CS].toString(16)}:${start.toString(16)}`);
    }
  }

  retryInstruction(): void {
    this.ip = this.instructionStart;
    this.waiting = true;
  }

  runUntil(stopStack: number, limit: number): boolean {
    const start = this.steps;
    this.waiting = false;
    while (!this.halted && !this.waiting && this.steps - start < limit) {
      this.step();
      if (this.ip === 0 && this.s[CS] === 0 && this.r[SP] === stopStack) return true;
    }
    if (!this.halted && !this.waiting && this.steps - start >= limit) throw new CpuError('The routine did not finish');
    return false;
  }
}
