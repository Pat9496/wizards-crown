export class DosFiles {
  private readonly files = new Map<string, Uint8Array>();

  constructor(entries: Iterable<[string, Uint8Array]>) {
    for (const [name, data] of entries) this.files.set(name.toLowerCase(), data);
  }

  names(): string[] {
    return [...this.files.keys()].sort();
  }

  exists(name: string): boolean {
    return this.files.has(name.toLowerCase());
  }

  read(name: string): Uint8Array {
    const data = this.files.get(name.toLowerCase());
    if (!data) throw new Error(`${name} not found in the DOS files`);
    return data;
  }
}
