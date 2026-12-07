/** A compact chart with a full-width hover target and keyboard access to every sample. */
export function statsChart(title: string, values: (number | null)[], format: (v: number | null) => string, currentLast: boolean, unit: string): HTMLElement {
  const box = document.createElement('div');
  box.className = 'tutorial-stats-chart';
  const head = document.createElement('div');
  head.className = 'tutorial-stats-chart-heading';
  const reading = document.createElement('span');
  reading.textContent = format(values.at(-1) ?? null);
  head.append(Object.assign(document.createElement('span'), { textContent: title }), reading);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const W = 260, H = 110, pad = 8;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `${title} by ${unit.toLowerCase()}`);
  svg.setAttribute('tabindex', '0');
  const known = values.filter((v): v is number => v !== null);
  const hi = (Math.max(0, ...known) || 1) * 1.1;
  const x = (i: number) => values.length <= 1 ? W / 2 : pad + i * (W - 2 * pad) / (values.length - 1);
  const y = (v: number) => H - pad - v / hi * (H - 2 * pad);
  const line = document.createElementNS(svg.namespaceURI, 'path');
  let connected = false;
  line.setAttribute('d', values.map((v, i) => {
    if (v === null) { connected = false; return ''; }
    const point = `${connected ? 'L' : 'M'}${x(i)},${y(v)}`; connected = true; return point;
  }).join(' '));
  line.setAttribute('fill', 'none'); line.setAttribute('stroke', 'currentColor');
  line.setAttribute('stroke-opacity', '0.5'); line.setAttribute('stroke-width', '1.5');
  svg.append(line);
  values.forEach((v, i) => {
    if (v === null) return;
    const dot = document.createElementNS(svg.namespaceURI, 'circle');
    dot.setAttribute('cx', String(x(i))); dot.setAttribute('cy', String(y(v)));
    dot.setAttribute('r', currentLast && i === values.length - 1 ? '4' : '2.5');
    dot.setAttribute('fill', currentLast && i === values.length - 1 ? '#4ad8ff' : 'currentColor');
    const label = document.createElementNS(svg.namespaceURI, 'title');
    label.textContent = `${unit} ${i + 1}: ${format(v)}`; dot.append(label); svg.append(dot);
  });
  const marker = document.createElementNS(svg.namespaceURI, 'line');
  marker.setAttribute('y1', '0'); marker.setAttribute('y2', String(H));
  marker.setAttribute('stroke', 'var(--accent)'); marker.setAttribute('stroke-dasharray', '3 3');
  marker.setAttribute('visibility', 'hidden'); svg.append(marker);
  const tooltip = document.createElement('div');
  tooltip.className = 'tutorial-stats-tooltip'; tooltip.setAttribute('role', 'tooltip'); tooltip.hidden = true;
  const footer = document.createElement('div'); footer.className = 'tutorial-stats-chart-footer';
  const range = document.createElement('div'); range.className = 'tutorial-stats-chart-range';
  range.textContent = values.length ? `Last ${values.length} ${unit.toLowerCase()}${values.length === 1 ? '' : 's'}` : 'No attempts yet';
  footer.append(range, tooltip);
  let selected = Math.max(0, values.length - 1);
  const show = (index: number) => {
    if (!values.length) return;
    selected = Math.max(0, Math.min(values.length - 1, index));
    reading.textContent = format(values[selected]);
    tooltip.textContent = `${unit} ${selected + 1} of ${values.length}: ${format(values[selected])}`;
    svg.setAttribute('aria-label', `${title}, ${tooltip.textContent}`);
    tooltip.hidden = false;
    range.hidden = true;
    marker.setAttribute('x1', String(x(selected))); marker.setAttribute('x2', String(x(selected)));
    marker.setAttribute('visibility', 'visible');
  };
  const hide = () => {
    tooltip.hidden = true; marker.setAttribute('visibility', 'hidden');
    range.hidden = false;
    svg.setAttribute('aria-label', `${title} by ${unit.toLowerCase()}`);
    reading.textContent = format(values.at(-1) ?? null);
  };
  svg.addEventListener('pointermove', (event) => {
    const transform = svg.getScreenCTM();
    if (!transform) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
    show(Math.round((point.x - pad) / (W - 2 * pad) * (values.length - 1)));
  });
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('focus', () => show(selected));
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', (event) => {
    const index = event.key === 'ArrowLeft' ? selected - 1 : event.key === 'ArrowRight' ? selected + 1
      : event.key === 'Home' ? 0 : event.key === 'End' ? values.length - 1 : null;
    if (index === null) return;
    event.preventDefault(); event.stopPropagation(); show(index);
  });
  box.append(head, svg, footer);
  return box;
}
