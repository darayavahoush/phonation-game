const key = (id) => `phonation.range.v1.${id || 'default'}`;
export function loadCalibration(id) {
  try { return JSON.parse(localStorage.getItem(key(id)) || 'null'); } catch { return null; }
}
export function saveCalibration(id, cal) {
  try { localStorage.setItem(key(id), JSON.stringify(cal)); } catch { /* storage blocked: fine */ }
}
export function clearCalibration(id) {
  try { localStorage.removeItem(key(id)); } catch { /* ignore */ }
}
