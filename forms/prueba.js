// Prueba de nivel online (enlace personal ?t=…). La corrección se hace en el servidor (función «prueba-nivel»).
const FN = 'https://dpnacxuavulpyyaobuev.supabase.co/functions/v1/prueba-nivel';
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRwbmFjeHVhdnVscHl5YW9idWV2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM4MTkwMzQsImV4cCI6MjEwOTM5NTAzNH0.Hg2iwEi2l5iVX7dbGobDMk8WAy_jkNpFKC-a5JksLtA';
const tarjeta = document.getElementById('tarjeta');
const t = new URLSearchParams(location.search).get('t') || '';
const el = (tag, attrs = {}, ...hijos) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'text') e.textContent = v; else e.setAttribute(k, v); }
  e.append(...hijos.filter(Boolean));
  return e;
};
const mensaje = (titulo, sub) => tarjeta.replaceChildren(el('h1', { text: titulo }), el('p', { class: 'sub', text: sub }));
const CLAVE = 'meh.prueba.' + t; // borrador en el propio dispositivo, por si se cierra la página
const leer = () => { try { return JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch { return {}; } };
const guardar = (b) => { try { localStorage.setItem(CLAVE, JSON.stringify(b)); } catch { /* sin almacenamiento */ } };

function pintar(d) {
  const b = { respuestas: {}, redaccion: '', oidas: {}, ...leer() };
  let n = 0;
  const preguntas = (lista) => lista.map((p) => el('fieldset', {}, el('legend', { text: `${++n}. ${p.q}` }), ...p.ops.map((o, i) => {
    const r = el('input', { type: 'radio', name: p.id, onchange: () => { b.respuestas[p.id] = i; guardar(b); } });
    r.checked = b.respuestas[p.id] === i;
    return el('label', {}, r, el('span', { text: o }));
  })));
  const audio = (l, i) => {
    const boton = el('button', { type: 'button', class: 'btn' });
    const texto = () => { const q = 2 - (b.oidas[i] || 0); boton.textContent = q > 0 ? `▶ Listen (${q} left)` : 'No plays left'; boton.disabled = q <= 0; };
    boton.addEventListener('click', () => {
      if (!('speechSynthesis' in window)) { boton.textContent = 'Your teacher will read this recording aloud'; boton.disabled = true; return; }
      const u = new SpeechSynthesisUtterance(l.guion.replace(/^[AB]: /gm, ''));
      u.lang = 'en-GB'; u.rate = 0.95;
      speechSynthesis.cancel();
      u.onstart = () => { b.oidas[i] = (b.oidas[i] || 0) + 1; guardar(b); texto(); };
      speechSynthesis.speak(u);
    });
    texto();
    return [el('h3', { text: l.titulo }), el('p', {}, boton), ...preguntas(l.preguntas)];
  };
  const red = el('textarea', { 'aria-label': 'Writing', oninput: () => { b.redaccion = red.value; guardar(b); cuenta(); } });
  red.value = b.redaccion;
  const palabras = el('p', { class: 'sub' });
  const cuenta = () => { palabras.textContent = `${red.value.trim() ? red.value.trim().split(/\s+/).length : 0} words`; };
  cuenta();
  const aviso = el('p', { class: 'aviso' });
  let confirmado = false;
  const total = d.uoe.length + d.read.preguntas.length + d.listen.reduce((s, l) => s + l.preguntas.length, 0);
  const enviar = el('button', { type: 'button', class: 'btn primary', text: 'Send my test' });
  enviar.addEventListener('click', async () => {
    const faltan = total - Object.keys(b.respuestas).length;
    if (!confirmado) { confirmado = true; aviso.textContent = `${faltan ? `${faltan} questions are unanswered. ` : ''}You can only send the test once. Press again to confirm.`; return; }
    enviar.disabled = true; aviso.textContent = 'Sending…';
    try {
      const r = await fetch(FN, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ t, respuestas: b.respuestas, redaccion: b.redaccion }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'The test could not be sent. Please try again.');
      try { localStorage.removeItem(CLAVE); } catch { /* */ }
      mensaje('Thank you!', 'Your test has been sent. Your teacher will do the speaking part with you.');
      window.scrollTo(0, 0);
    } catch (ex) { enviar.disabled = false; confirmado = false; aviso.textContent = ex.message; }
  });
  tarjeta.replaceChildren(el('div', { class: 'pr' },
    el('h1', { text: d.titulo }), el('p', { class: 'sub', text: `Hello ${d.nombre}! You have about 60 minutes. Do not use dictionaries or translators.` }),
    el('p', { text: 'Welcome to your My English House assessment. This test follows the Common European Framework of Reference for Languages (CEFR) and helps us understand what you can already do in English, so that we can plan your next steps. It is not a pass or fail exam: just answer as naturally as you can. It has four parts, and your teacher will do the speaking part with you.' }),
    el('h2', { text: 'Part 1 · Use of English' }), ...preguntas(d.uoe),
    el('h2', { text: 'Part 2 · Reading' }), el('h3', { text: d.read.titulo }), ...d.read.texto.map((p) => el('p', { text: p })), ...preguntas(d.read.preguntas),
    el('h2', { text: 'Part 3 · Listening' }), el('p', { class: 'sub', text: 'You can hear each recording twice.' }), ...d.listen.flatMap(audio),
    el('h2', { text: 'Part 4 · Writing' }), el('p', { text: d.writing }), red, palabras, aviso, enviar));
}

async function iniciar() {
  if (!t) return mensaje('My English House', 'Please use the personal link your teacher sent you.');
  try {
    const r = await fetch(`${FN}?t=${encodeURIComponent(t)}`, { headers: { apikey: KEY } });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Not available');
    if (d.entregada) return mensaje('Test already sent', 'This test has already been completed. Thank you!');
    pintar(d);
  } catch (ex) { mensaje('Test not available', ex.message); }
}
iniciar();
