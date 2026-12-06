/**
 * Generates a realistic 512-atom unlabelled urea Extended XYZ string (64 urea molecules = 512 atoms)
 * inside a 17.2 x 17.2 x 17.2 Å cubic simulation cell with forces_dft.
 * Intentionally wraps several molecules across periodic box boundaries so selected-only PBC inspection
 * can be demonstrated and verified directly.
 */
export function generateSample512UreaXYZ(): string {
  const L = 17.2;
  const grid = 4; // 4 x 4 x 4 = 64 molecules * 8 atoms = 512 atoms
  const spacing = L / grid;

  // Deterministic PRNG (Mulberry32)
  let seed = 20260412;
  const rand = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // Planar urea local geometry (Å) relative to C atom
  const template: Array<{ el: string; pos: [number, number, number] }> = [
    { el: 'C', pos: [0.0, 0.0, 0.0] },
    { el: 'O', pos: [0.0, 1.24, 0.0] },
    { el: 'N', pos: [-1.16, -0.68, 0.0] },
    { el: 'N', pos: [1.16, -0.68, 0.0] },
    { el: 'H', pos: [-2.03, -0.18, 0.0] },
    { el: 'H', pos: [-1.16, -1.69, 0.0] },
    { el: 'H', pos: [2.03, -0.18, 0.0] },
    { el: 'H', pos: [1.16, -1.69, 0.0] },
  ];

  const wrap = (v: number) => ((v % L) + L) % L;

  const lines: string[] = [];
  lines.push('512');
  lines.push(
    `Lattice="${L.toFixed(1)} 0.0 0.0 0.0 ${L.toFixed(1)} 0.0 0.0 0.0 ${L.toFixed(1)}" Properties=species:S:1:pos:R:3:forces_dft:R:3 energy=-12345.678912 pbc="T T T" config_type="liquid_urea_512"`,
  );

  for (let gx = 0; gx < grid; gx++) {
    for (let gy = 0; gy < grid; gy++) {
      for (let gz = 0; gz < grid; gz++) {
        // Place molecules at grid intersections (gx === 0 sits right on x=0 boundary -> splits across box!)
        const cx = gx * spacing + (rand() - 0.5) * 0.55;
        const cy = gy * spacing + (rand() - 0.5) * 0.55;
        const cz = gz * spacing + (rand() - 0.5) * 0.55;

        // Deterministic 3D rotation angles
        const rx = rand() * Math.PI * 2;
        const ry = rand() * Math.PI * 2;
        const rz = rand() * Math.PI * 2;

        const cosX = Math.cos(rx), sinX = Math.sin(rx);
        const cosY = Math.cos(ry), sinY = Math.sin(ry);
        const cosZ = Math.cos(rz), sinZ = Math.sin(rz);

        for (const atom of template) {
          let [x, y, z] = atom.pos;
          // Rotate X
          let y1 = y * cosX - z * sinX;
          let z1 = y * sinX + z * cosX;
          y = y1;
          z = z1;
          // Rotate Y
          let x2 = x * cosY + z * sinY;
          let z2 = -x * sinY + z * cosY;
          x = x2;
          z = z2;
          // Rotate Z
          let x3 = x * cosZ - y * sinZ;
          let y3 = x * sinZ + y * cosZ;
          x = x3;
          y = y3;

          const px = wrap(cx + x);
          const py = wrap(cy + y);
          const pz = wrap(cz + z);

          const fx = (rand() - 0.5) * 1.6;
          const fy = (rand() - 0.5) * 1.6;
          const fz = (rand() - 0.5) * 1.6;

          lines.push(
            `${atom.el} ${px.toFixed(8)} ${py.toFixed(8)} ${pz.toFixed(8)} ${fx.toFixed(8)} ${fy.toFixed(8)} ${fz.toFixed(8)}`,
          );
        }
      }
    }
  }

  return `${lines.join('\n')}\n`;
}
