/** A lit wick: a warm point light for the meshes and a soft flame drawn over them. */
let count = 0;

export function flame([x, y, z], size = 1, power = 1) {
  const id = `flame${count++}`;
  const light = {
    at: [x, y + 1.1 * size, z],
    colour: [1, 0.48, 0.14],
    power: 5 * power * size * size,
    soft: 1.6 * size * size,
  };
  const over = (project) => {
    const [px, py] = project([x, y, z]);
    const k = (py - project([x, y + size, z])[1]) / 100;
    const f = (n) => (n * k).toFixed(1);
    const at = `translate(${px.toFixed(1)} ${py.toFixed(1)}) scale(${k.toFixed(4)})`;
    return `<defs>
<radialGradient id="${id}h" cx="0" cy="-120" r="620" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FFC766" stop-opacity="0.5"/><stop offset="0.25" stop-color="#FFA63D" stop-opacity="0.2"/><stop offset="1" stop-color="#FF8A1E" stop-opacity="0"/></radialGradient>
<linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFB02E"/><stop offset="0.45" stop-color="#FFE08A"/><stop offset="0.8" stop-color="#FFF6D8"/><stop offset="1" stop-color="#7C8FE0" stop-opacity="0.7"/></linearGradient>
<filter id="${id}s" x="-50%" y="-30%" width="200%" height="160%"><feGaussianBlur stdDeviation="${f(4) > 0.6 ? 4 : 3}"/></filter></defs>
<g transform="${at}"><circle cy="-120" r="620" fill="url(#${id}h)"/>
<path d="M0 8C-34 0 -48 -46 -34 -94C-24 -130 -4 -160 4 -214C14 -160 42 -128 44 -80C46 -34 30 2 0 8Z" fill="url(#${id}b)" filter="url(#${id}s)"/>
<path d="M0 -8C-14 -16 -20 -44 -12 -72C-6 -92 2 -104 4 -124C10 -100 22 -86 20 -56C18 -30 12 -14 0 -8Z" fill="#FFFDF2" filter="url(#${id}s)" opacity="0.9"/>
<path d="M0 16C-3 0 2 -18 6 -30" fill="none" stroke="#3A2415" stroke-width="7" stroke-linecap="round"/></g>`;
  };
  return { light, over };
}
