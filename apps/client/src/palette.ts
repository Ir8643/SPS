/** Team colors that can switch to a colorblind-friendly set (blue vs orange). */
export const PAL = { enemy: "#f87171", enemyHex: 0xef4444, ally: "#60a5fa", allyHex: 0x3b82f6 };

export function setColorblind(on: boolean) {
  PAL.enemy = on ? "#ffb020" : "#f87171";
  PAL.enemyHex = on ? 0xff9500 : 0xef4444;
  document.body.classList.toggle("cb", on);
}
