// Dev-only: synthetic sources for the compositor lab (a realistic app screenshot, a "photo").

/** A believable SaaS dashboard at 1920x1080 (text, charts, table) to judge sharpness and beauty. */
export function drawDashboard(w = 1920, h = 1080): OffscreenCanvas {
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d')!;
  const font = (wt: number, px: number) => `${wt} ${px}px Inter, system-ui, sans-serif`;
  g.fillStyle = '#f7f8fb';
  g.fillRect(0, 0, w, h);
  // Sidebar
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 280, h);
  g.fillStyle = '#eceef3';
  g.fillRect(279, 0, 1, h);
  g.fillStyle = '#6d5dfc';
  g.beginPath();
  g.roundRect(32, 32, 40, 40, 10);
  g.fill();
  g.fillStyle = '#14151a';
  g.font = font(700, 22);
  g.fillText('Acme Analytics', 86, 60);
  const nav = ['Overview', 'Reports', 'Customers', 'Revenue', 'Integrations', 'Settings'];
  nav.forEach((n, i) => {
    const y = 130 + i * 52;
    if (i === 0) {
      g.fillStyle = '#efedff';
      g.beginPath();
      g.roundRect(20, y - 30, 240, 44, 10);
      g.fill();
    }
    g.fillStyle = i === 0 ? '#5b4af5' : '#5c6070';
    g.font = font(i === 0 ? 600 : 500, 18);
    g.fillText(n, 56, y);
    g.beginPath();
    g.arc(36, y - 6, 6, 0, Math.PI * 2);
    g.fill();
  });
  // Header
  g.fillStyle = '#14151a';
  g.font = font(700, 34);
  g.fillText('Overview', 330, 86);
  g.fillStyle = '#7a7f8f';
  g.font = font(500, 17);
  g.fillText('Last 30 days · Updated 2 minutes ago', 330, 116);
  g.fillStyle = '#5b4af5';
  g.beginPath();
  g.roundRect(w - 230, 52, 180, 48, 12);
  g.fill();
  g.fillStyle = '#fff';
  g.font = font(600, 17);
  g.fillText('+ New report', w - 196, 82);
  // KPI cards
  const kpis: Array<[string, string, string, string]> = [
    ['Revenue', '$84,230', '+12.4%', '#16a34a'],
    ['Active users', '12,849', '+5.1%', '#16a34a'],
    ['Churn', '1.8%', '-0.3%', '#dc2626'],
    ['NPS', '62', '+4', '#16a34a'],
  ];
  const cw = (w - 330 - 50 - 3 * 24) / 4;
  kpis.forEach(([label, value, delta, color], i) => {
    const x = 330 + i * (cw + 24);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.roundRect(x, 160, cw, 150, 16);
    g.fill();
    g.strokeStyle = '#eceef3';
    g.stroke();
    g.fillStyle = '#7a7f8f';
    g.font = font(500, 17);
    g.fillText(label, x + 24, 200);
    g.fillStyle = '#14151a';
    g.font = font(700, 40);
    g.fillText(value, x + 24, 256);
    g.fillStyle = color;
    g.font = font(600, 16);
    g.fillText(delta, x + 24, 288);
  });
  // Chart card
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.roundRect(330, 340, 1000, 420, 16);
  g.fill();
  g.strokeStyle = '#eceef3';
  g.stroke();
  g.fillStyle = '#14151a';
  g.font = font(600, 20);
  g.fillText('Revenue over time', 356, 384);
  g.strokeStyle = '#f0f1f5';
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    g.moveTo(356, 440 + i * 70);
    g.lineTo(1300, 440 + i * 70);
    g.stroke();
  }
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 30; i++) pts.push([356 + i * 31.4, 690 - (Math.sin(i / 4) * 60 + i * 7 + Math.cos(i * 1.7) * 18)]);
  const area = g.createLinearGradient(0, 420, 0, 720);
  area.addColorStop(0, 'rgba(109,93,252,0.28)');
  area.addColorStop(1, 'rgba(109,93,252,0)');
  g.beginPath();
  g.moveTo(pts[0][0], 720);
  pts.forEach(([x, y]) => g.lineTo(x, y));
  g.lineTo(pts[pts.length - 1][0], 720);
  g.fillStyle = area;
  g.fill();
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.strokeStyle = '#6d5dfc';
  g.lineWidth = 3;
  g.stroke();
  g.lineWidth = 1;
  // Side list
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.roundRect(1354, 340, w - 1354 - 50, 420, 16);
  g.fill();
  g.strokeStyle = '#eceef3';
  g.stroke();
  g.fillStyle = '#14151a';
  g.font = font(600, 20);
  g.fillText('Top customers', 1380, 384);
  const people = ['Northwind', 'Globex', 'Initech', 'Umbrella', 'Hooli', 'Stark Ind.'];
  people.forEach((p, i) => {
    const y = 430 + i * 54;
    g.fillStyle = ['#fca5a5', '#fcd34d', '#86efac', '#93c5fd', '#c4b5fd', '#f9a8d4'][i];
    g.beginPath();
    g.arc(1398, y - 6, 16, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#14151a';
    g.font = font(600, 17);
    g.fillText(p, 1426, y);
    g.fillStyle = '#7a7f8f';
    g.font = font(500, 16);
    g.fillText(`$${(9800 - i * 1130).toLocaleString('en-US')}`, w - 170, y);
  });
  // Table
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.roundRect(330, 790, w - 380, 250, 16);
  g.fill();
  g.strokeStyle = '#eceef3';
  g.stroke();
  const cols = ['Invoice', 'Customer', 'Status', 'Amount', 'Date'];
  cols.forEach((col, i) => {
    g.fillStyle = '#7a7f8f';
    g.font = font(600, 15);
    g.fillText(col.toUpperCase(), 356 + i * 300, 834);
  });
  for (let r = 0; r < 4; r++) {
    const y = 884 + r * 44;
    const row = [`INV-20${41 + r}`, people[r], r % 2 ? 'Pending' : 'Paid', `$${(1200 + r * 340).toLocaleString('en-US')}.00`, `Nov ${20 + r}, 2026`];
    row.forEach((cell, i) => {
      g.fillStyle = i === 2 ? (r % 2 ? '#b45309' : '#15803d') : '#24262d';
      g.font = font(500, 17);
      g.fillText(cell, 356 + i * 300, y);
    });
  }
  // A cursor near the top-right KPI (where the zoom will focus)
  g.fillStyle = '#111';
  g.strokeStyle = '#fff';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(1500, 230);
  g.lineTo(1500, 262);
  g.lineTo(1509, 254);
  g.lineTo(1516, 270);
  g.lineTo(1521, 268);
  g.lineTo(1514, 252);
  g.lineTo(1526, 252);
  g.closePath();
  g.stroke();
  g.fill();
  return c;
}

/** A colourful soft "photo" for the image-background mode. */
export function drawPhoto(w = 1600, h = 1000): OffscreenCanvas {
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#203a6b');
  sky.addColorStop(0.55, '#e0766a');
  sky.addColorStop(1, '#f6c27a');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffe2a8';
  g.beginPath();
  g.arc(w * 0.62, h * 0.58, h * 0.12, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#2a1d3a';
  g.beginPath();
  g.moveTo(0, h * 0.75);
  for (let x = 0; x <= w; x += 40) g.lineTo(x, h * 0.72 - Math.sin(x / 130) * 50 - Math.cos(x / 57) * 18);
  g.lineTo(w, h);
  g.lineTo(0, h);
  g.fill();
  return c;
}
