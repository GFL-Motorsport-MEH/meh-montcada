// Agenda semanal y mensual de Recogidas (y de las autorizaciones de salida), como Cumpleaños pero solo de lunes a viernes.
// Info reducida: hora, niño y clase del colegio (con el mismo tipo de letra que el nombre). El color es el del nivel en la academia.
import { h, clear } from '../ui.js';
import { leerV, guardarV } from '../vista.js';
import { COLORES_NIVEL, nivelNum, hhmm } from './kit.js';

const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => d.toISOString().slice(0, 10);
const aFecha = (s) => new Date(`${s}T00:00:00Z`);
const sumar = (s, n) => { const d = aFecha(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const lunesDe = (f) => sumar(f, -((aFecha(f).getUTCDay() + 6) % 7));
const diaSemana = (f) => ((aFecha(f).getUTCDay() + 6) % 7) + 1; // 1 = lunes … 7 = domingo (igual que r.dias)
const corto = (f) => aFecha(f).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' }).replace('.', '');
const mesTxt = (f) => aFecha(f).toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

const estado = {}; // por clave de agenda: { modo, ancla } (se conservan al cambiar de pestaña)

// recs: filas con alumno, dias y hora; nombre(alumno) → texto; clase(r) → texto de la clase del colegio; abrir(r) abre la ficha
// extra (opcional): { clave, label, render() } añade una tercera vista junto a Semana y Mes; onModo(modo) avisa de cada cambio de vista
export function vistaAgenda({ clave = 'recogidas', recs, nombre, clase, abrir, hora = (r) => r.hora_recogida ?? r.hora, extra = null, onModo = null }) {
  const modoGuardado = leerV(`${clave}.agenda.modo`, 'semana');
  const E = estado[clave] || (estado[clave] = { modo: modoGuardado === 'mes' ? 'mes' : extra && modoGuardado === extra.clave ? extra.clave : 'semana', ancla: hoyISO() });
  if (E.modo !== 'semana' && E.modo !== 'mes' && E.modo !== extra?.clave) E.modo = 'semana';
  const caja = h('div', { class: 'ac-cum ac-rag' });
  const delDia = (f) => { const d = diaSemana(f); return recs.filter((r) => (r.dias || []).includes(d)).sort((a, b) => (hora(a) || '99').localeCompare(hora(b) || '99') || nombre(a.alumno).localeCompare(nombre(b.alumno), 'es')); };

  function linea(r, mini = false) {
    const [bg, fg] = COLORES_NIVEL[nivelNum(r.alumno?.nivel)] || ['#e5e7eb', '#374151'];
    const nom = nombre(r.alumno); const cl = clase(r); const hr = hora(r);
    return h('button', { class: 'ac-rag-r' + (mini ? ' mini' : ''), type: 'button', style: `--bg:${bg};--fg:${fg}`, title: [nom, cl, hr ? hhmm(hr) : null].filter(Boolean).join(' · '), onclick: () => abrir(r) },
      hr ? h('b', {}, hhmm(hr)) : null, hr ? ' ' : null, nom, cl ? ` · ${cl}` : '');
  }

  function pintar() {
    if (onModo) onModo(E.modo);
    const hoy = hoyISO(); const semana = lunesDe(E.ancla);
    const nav = (paso) => { E.ancla = E.modo === 'mes' ? (() => { const d = aFecha(E.ancla); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + paso); return iso(d); })() : sumar(E.ancla, 7 * paso); pintar(); };
    const titulo = E.modo === 'mes' ? mesTxt(E.ancla) : `${corto(semana)} – ${corto(sumar(semana, 4))} ${aFecha(sumar(semana, 4)).getUTCFullYear()}`;
    const cambia = (m) => { E.modo = m; guardarV(`${clave}.agenda.modo`, m); pintar(); };
    const barra = h('div', { class: 'ac-cum-barra' },
      h('div', { class: 'ac-cum-nav' },
        h('button', { class: 'btn small', type: 'button', 'aria-label': E.modo === 'mes' ? 'Mes anterior' : 'Semana anterior', onclick: () => nav(-1) }, '‹'),
        h('button', { class: 'btn small', type: 'button', onclick: () => { E.ancla = hoyISO(); pintar(); } }, 'Hoy'),
        h('button', { class: 'btn small', type: 'button', 'aria-label': E.modo === 'mes' ? 'Mes siguiente' : 'Semana siguiente', onclick: () => nav(1) }, '›'),
        h('h3', {}, titulo)),
      h('div', { class: 'segmented', role: 'tablist' }, [['semana', 'Semana'], ['mes', 'Mes'], ...(extra ? [[extra.clave, extra.label]] : [])].map(([k, l]) => h('button', { class: 'seg-btn', role: 'tab', type: 'button', 'aria-selected': String(E.modo === k), onclick: () => cambia(k) }, l))));

    let cuerpo;
    if (extra && E.modo === extra.clave) {
      const barraX = h('div', { class: 'ac-cum-barra' }, h('h3', {}, extra.label), barra.lastChild);
      clear(caja, barraX, extra.render(), h('div', { class: 'small muted' }, 'Pulsa Semana o Mes para volver a la agenda.'));
      return;
    }
    if (E.modo === 'semana') {
      cuerpo = h('div', { class: 'ac-cum-semana ac-rag-sem' }, DIAS.map((nom, i) => {
        const f = sumar(semana, i); const lista = delDia(f);
        return h('section', { class: 'ac-cum-dia' + (f === hoy ? ' hoy' : ''), 'aria-label': `${nom} ${corto(f)}` },
          h('header', { class: 'ac-cum-cab' }, h('span', { class: 'ac-cum-dsem' }, nom.slice(0, 3)), h('span', { class: 'ac-cum-num' }, String(Number(f.slice(8)))), h('span', { class: 'ac-cum-mes' }, corto(f).split(' ').slice(1).join(' ')),
            lista.length ? h('span', { class: 'ac-rag-cuenta', title: plural(lista.length, 'niño', 'niños') }, String(lista.length)) : null),
          lista.map((r) => linea(r)), !lista.length ? h('div', { class: 'ac-cum-vacio' }, '·') : null);
      }));
    } else {
      const mes = E.ancla.slice(0, 7); const primero = `${mes}-01`;
      const ult = (() => { const d = aFecha(primero); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return iso(d); })();
      const filasSem = []; // una fila por semana: al imprimir, cada semana entera va en la misma página
      for (let lun = lunesDe(primero); lun <= ult; lun = sumar(lun, 7)) {
        const dias = [0, 1, 2, 3, 4].map((i) => sumar(lun, i));
        if (!dias.some((f) => f.slice(0, 7) === mes)) continue; // semana sin días laborables del mes
        const celdas = [];
        for (const f of dias) {
          const fuera = f.slice(0, 7) !== mes; const lista = fuera ? [] : delDia(f);
          celdas.push(h('div', { class: 'ac-rag-celda' + (fuera ? ' fuera' : '') + (f === hoy ? ' hoy' : '') + (lista.length > 18 ? ' muchos' : '') },
            h('div', { class: 'ac-rag-num' }, String(Number(f.slice(8))), lista.length ? h('span', { class: 'ac-rag-cuenta' }, String(lista.length)) : null),
            lista.slice(0, 6).map((r) => linea(r, true)),
            lista.slice(6).map((r) => { const b = linea(r, true); b.classList.add('extra'); return b; }), // solo se ven al imprimir
            lista.length > 6 ? h('button', { class: 'ac-rag-mas', type: 'button', title: lista.slice(6).map((r) => nombre(r.alumno)).join(', '), onclick: () => { E.modo = 'semana'; E.ancla = f; pintar(); } }, `+${lista.length - 6} más`) : null));
        }
        filasSem.push(h('div', { class: 'ac-rag-semfila' }, celdas));
      }
      cuerpo = h('div', { class: 'ac-rag-mes' }, h('div', { class: 'ac-rag-semfila cab' }, DIAS.map((n) => h('div', { class: 'ac-rag-cab' }, n.slice(0, 3)))), filasSem);
    }
    clear(caja, barra, cuerpo, h('div', { class: 'small muted' }, recs.length ? 'Cada uno se repite todas las semanas en los días marcados. Pulsa uno para abrir su ficha.' : 'No hay nada activo con este filtro.'));
  }
  pintar();
  return caja;
}
