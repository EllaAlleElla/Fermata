export function draw(canvas: HTMLCanvasElement) {
  let seed = 86;

  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const art = canvas.getContext("2d")!;
  let sky = art.createLinearGradient(0, 0, 170, 340);
  sky.addColorStop(0, "#8bb7b3");
  sky.addColorStop(0.7, "#f4deaf");
  sky.addColorStop(1, "#f9bf87");
  art.fillStyle = sky;
  art.fillRect(0, 0, 520, 520);
  art.fillStyle = "#d95232";
  art.beginPath();
  art.arc(332, 197, 83, 0, 2 * Math.PI);
  art.fill();
  art.lineWidth = 1.7;
  art.strokeStyle = "#f8f3d7";
  art.beginPath();
  art.arc(332, 197, 129, 0, 2 * Math.PI);
  art.stroke();
  for (let b = 0; b < 5; b++) {
    const x = 65 + b * 39,
      y = 117 - 13 * b + 12 * Math.sin(b * 3.8);
    art.strokeStyle = "#174142";
    art.lineWidth = 3;
    art.beginPath();
    art.moveTo(x - 11, y + 1);
    art.quadraticCurveTo(x - 3, y + 1, x, y + 7);
    art.quadraticCurveTo(x + 2, y, x + 9, y - 3);
    art.stroke();
  }
  [
    "#629593",
    "#457c7d",
    "#186164",
    "#0d4d54",
    "#0b3d43",
    "#0c333c",
    "#082835",
  ].forEach((c, j) => {
    const fx = (x: number) =>
      213 +
      43 * j +
      Math.sin(x / 114 - j * 1.6) * 34 +
      Math.sin(x / 57 + j) * 10 +
      Math.sin(x / 24 + j) * 3;
    art.fillStyle = c;
    art.beginPath();
    art.moveTo(0, 520);
    for (let i = 0; i <= 520; i++) art.lineTo(i, fx(i));
    art.lineTo(520, 520);
    art.fill();
    art.strokeStyle = "#f8f1bf95";
    art.lineWidth = 1.4;
    for (let k = 0; k < 8; k++) {
      art.beginPath();
      let a = rand() * 400;
      for (let i = a; i < a + 160; i++) art.lineTo(i, fx(i) + k * 3 + 3);
      art.stroke();
    }
    for (let k = 0; k < 60; k++) {
      let x = rand() * 520;
      art.fillStyle = "#eee9bc77";
      art.fillRect(x, fx(x) + rand() * 62, rand() * 14, 1.3);
    }
  });
  for (let k = 0; k < 62000; k++) {
    art.fillStyle = rand() > 0.5 ? "#132f3920" : "#fffbdf22";
    art.fillRect(rand() * 520, rand() * 520, 1.45, 1.45);
  }
}
let cached = "";
export function cover() {
  if (!cached) {
    const c = document.createElement("canvas");
    c.width = c.height = 520;
    draw(c);
    cached = c.toDataURL("image/jpeg", 0.94);
  }
  return cached;
}
