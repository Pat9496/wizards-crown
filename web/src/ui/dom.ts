export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
  attributes: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

export const field = (label: string, select: HTMLSelectElement) => {
  const wrapper = element('label', `${label} `);
  wrapper.append(select);
  return wrapper;
};
