// Pop-up de detalle sobre un icono (p. ej. el «!» de la comprobación de la gestoría).
// Aparece cuando el ratón se queda quieto sobre el icono (0,5 s), al enfocarlo con el teclado o al tocarlo en el móvil;
// se queda abierto mientras el ratón esté en el icono o en el propio pop-up (para poder leerlo y hacer scroll).
const ESPERA_MS = 500;
let pop = null, timer = null, cierre = null, actual = null, t0 = 0;

function ocultar() {
  clearTimeout(timer); clearTimeout(cierre); timer = cierre = null;
  if (pop) { pop.classList.remove('visible'); pop.replaceChildren(); }
  if (actual) { actual.removeAttribute('aria-describedby'); actual = null; }
}
function programarCierre() { clearTimeout(cierre); cierre = setTimeout(ocultar, 250); }

function mostrar(el, contenido) {
  const c = contenido(); if (!c || !el.isConnected) return;
  clearTimeout(cierre);
  if (!pop) {
    pop = document.createElement('div'); pop.className = 'popup-detalle'; pop.id = 'popup-detalle'; pop.setAttribute('role', 'tooltip');
    pop.addEventListener('pointerenter', () => clearTimeout(cierre));
    pop.addEventListener('pointerleave', programarCierre);
    document.body.append(pop);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ocultar(); });
    document.addEventListener('pointerdown', (e) => { if (pop && !pop.contains(e.target) && e.target !== actual) ocultar(); }, true);
    document.addEventListener('scroll', (e) => { if (pop && !pop.contains(e.target)) ocultar(); }, true);
  }
  pop.replaceChildren();
  const t = document.createElement('div'); t.className = 'popup-titulo'; t.textContent = c.titulo || '';
  pop.append(t);
  if (c.lineas?.length) { const ul = document.createElement('ul'); for (const l of c.lineas) { const li = document.createElement('li'); li.textContent = l; ul.append(li); } pop.append(ul); }
  actual = el; el.setAttribute('aria-describedby', 'popup-detalle');
  pop.classList.add('visible'); t0 = Date.now();
  const r = el.getBoundingClientRect(), w = pop.offsetWidth, hh = pop.offsetHeight;
  const x = Math.max(8, Math.min(window.innerWidth - w - 8, r.left));
  const y = r.bottom + 6 + hh > window.innerHeight ? Math.max(8, r.top - hh - 6) : r.bottom + 6;
  pop.style.left = `${x}px`; pop.style.top = `${y}px`;
}

// contenido: () => ({ titulo, lineas: [texto, …] }) — se calcula al abrir, así siempre está al día
export function ponerPopup(el, contenido) {
  el.tabIndex = 0;
  el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'touch') return; clearTimeout(cierre); if (actual === el) return; clearTimeout(timer); timer = setTimeout(() => mostrar(el, contenido), ESPERA_MS); });
  el.addEventListener('pointerleave', () => { clearTimeout(timer); if (actual === el) programarCierre(); });
  el.addEventListener('focus', () => mostrar(el, contenido));
  el.addEventListener('blur', () => { if (actual === el) programarCierre(); });
  el.addEventListener('click', () => { if (actual !== el) mostrar(el, contenido); else if (Date.now() - t0 > 400) ocultar(); }); // toque en el móvil (el clic justo después de enfocar no lo cierra)
  return el;
}
export { ocultar as ocultarPopup };
