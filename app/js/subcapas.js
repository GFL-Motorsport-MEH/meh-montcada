// Subcapas dentro de una pestaña (lista → informe → examen, grupos → documentos, carpetas…).
// - Al entrar en una subcapa se añade un paso al historial del navegador (misma dirección): la flecha ← del navegador
//   (o el botón «← Volver» de la pantalla) vuelve un paso atrás dentro de la pestaña en lugar de saltar a otra pestaña.
// - Pinchar otra vez la pestaña en la que estás vuelve a su origen (la pantalla inicial de esa pestaña).
// Cada pantalla con subcapas dice cómo volver a su origen (alOrigen) y, al entrar en una subcapa, cómo deshacer ese paso (entrar).

let ruta = null;      // pestaña (ruta) a la que pertenecen la pila y el origen
let origen = null;    // función que deja la pestaña en su pantalla inicial
let pila = [];        // pila[n] = cómo volver del nivel n+1 al nivel n
let ignorar = 0;      // popstate provocados por nosotros (al volver al origen)

const nivel = () => (history.state && history.state.subcapa) || 0;
const rutaDe = (hash) => (String(hash || '').match(/^#\/(\w+)/) || [])[1] || '';

// main.js la llama antes de pintar una pestaña: si es otra pestaña, se olvida lo de la anterior
export function pestana(r) {
  if (r === ruta) return;
  ruta = r; origen = null; pila = [];
}

// la pantalla registra cómo volver a su inicio (se puede llamar en cada repintado: vale la última)
export function alOrigen(fn) { origen = fn; }

// la pantalla entra en una subcapa; volver = cómo dejarla como estaba antes de entrar (sin tocar el historial)
export function entrar(volver) {
  const n = nivel();
  pila.length = n; pila[n] = volver;
  history.pushState({ ...(history.state || {}), subcapa: n + 1 }, '', location.href);
}

// botón «← Volver» de la pantalla: un paso atrás (igual que la flecha del navegador)
export function atras(sinHistorial) {
  if (nivel() > 0 && pila[nivel() - 1]) { history.back(); return; }
  sinHistorial?.();
}

// pinchar la pestaña en la que ya estás: a su origen, y se quitan del historial los pasos de las subcapas
export function irAlOrigen() {
  const n = nivel();
  pila = [];
  if (n > 0) { ignorar++; history.go(-n); }
  if (origen) { origen(); return true; }
  return false;
}

// flecha ← / → del navegador dentro de la misma pestaña
window.addEventListener('popstate', () => {
  if (ignorar) { ignorar--; return; }
  if (rutaDe(location.hash) !== ruta) return; // cambio de pestaña: lo pinta hashchange
  const n = nivel();
  if (pila[n]) { const f = pila[n]; pila.length = n; f(); }
  else if (n === 0 && origen) { pila = []; origen(); }
});
