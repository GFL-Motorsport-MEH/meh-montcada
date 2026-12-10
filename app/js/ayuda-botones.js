// Ayuda en todos los botones: si se deja el ratón encima más de 2 segundos aparece una descripción de para qué sirve.
// Texto: data-ayuda del botón → su title/aria-label → el diccionario de abajo (por el texto del botón) → una frase genérica con su texto.
const ESPERA_MS = 2000;

const DICCIONARIO = [
  [/^(guardar|guardar cambios|guardar ajustes|guardar notas|guardar precios|guardar formulario|guardar gasto|guardar contraseña)/i, 'Guarda lo que has escrito o cambiado en esta pantalla.'],
  [/^(cancelar|descartar|listo|cerrar|salir)$/i, 'Cierra esta ventana o pantalla; lo que no hayas guardado no se guarda.'],
  [/^×$|^✕$/, 'Cierra o quita este elemento.'],
  [/^(aplicar|aplicar cambios de nivel)/i, 'Aplica lo elegido a los elementos seleccionados.'],
  [/^pagado$/i, 'Marca las cuotas seleccionadas como pagadas (con la fecha de hoy).'],
  [/^sin pagar$/i, 'Quita el «pagado» de las cuotas seleccionadas.'],
  [/^recibo hecho$/i, 'Marca que ya se ha hecho el recibo de las cuotas seleccionadas.'],
  [/^sin recibo$/i, 'Quita la marca de «recibo hecho» de las cuotas seleccionadas.'],
  [/^devuelto$/i, 'Marca las cuotas seleccionadas como devueltas (el banco devolvió el cobro).'],
  [/^exento$/i, 'Marca las cuotas seleccionadas como exentas: no se cobran ni cuentan en los totales.'],
  [/^importe…?$/i, 'Cambia a mano el importe de las cuotas seleccionadas.'],
  [/^quitar selección/i, 'Deja de tener celdas seleccionadas.'],
  [/^quitar orden|^✕ quitar orden/i, 'Quita el orden que has elegido y vuelve al orden por defecto.'],
  [/^quitar filtros/i, 'Borra todos los filtros y vuelve a mostrar todo.'],
  [/^restablecer/i, 'Devuelve esta configuración al valor original.'],
  [/^restaurar el orden/i, 'Devuelve las pestañas al orden original.'],
  [/^generar mensualidad/i, 'Crea las mensualidades del mes elegido para los alumnos que aún no la tienen.'],
  [/^generar welcome pack/i, 'Crea el welcome pack de los alumnos inscritos que aún no lo tienen.'],
  [/^precios wp/i, 'Abre los precios del welcome pack según el nivel del alumno.'],
  [/^crear remesa/i, 'Crea la remesa bancaria del mes con las cuotas domiciliadas pendientes.'],
  [/^editar remesas/i, 'Abre la edición de las remesas del mes.'],
  [/^importar|^importa/i, 'Lee un archivo (Excel, CSV o del CRM Franquicia) y trae sus datos a la web; antes de guardar te enseña una vista previa.'],
  [/^exportar|^descargar csv/i, 'Descarga estos datos en un archivo que se abre con Excel.'],
  [/^descargar copia/i, 'Descarga una copia de seguridad de los datos.'],
  [/^descargar paquete/i, 'Descarga en un ZIP las facturas y archivos del periodo.'],
  [/^descargar/i, 'Descarga este archivo a tu dispositivo.'],
  [/^imprimir/i, 'Abre la impresión o guarda como PDF lo que ves.'],
  [/^(\+|＋)\s*nuev[oa]|^\+ crear|^crear |^＋ añadir|^\+ añadir|^\+ registrar|^\+ subir/i, 'Crea un elemento nuevo del tipo indicado en el botón.'],
  [/^(\+|＋)$/, 'Añade un elemento o una fila nueva.'],
  [/^añadir/i, 'Añade el elemento indicado.'],
  [/^registrar baja/i, 'Registra la baja del alumno con su fecha y motivo.'],
  [/^(editar|✎)/i, 'Edita este elemento.'],
  [/^archivar antiguos/i, 'Archiva de golpe los contactos más antiguos que los meses que indiques (no se borra nada).'],
  [/^archivar/i, 'Oculta este contacto de la lista; se puede restaurar desde «Solo archivados».'],
  [/^restaurar$/i, 'Vuelve a mostrar este contacto archivado en la lista de activos.'],
  [/^(borrar|🗑|quitar$|quitar enlaces|quitar foto)/i, 'Quita o borra este elemento (te pide confirmar si es importante).'],
  [/^(ver|abrir)/i, 'Abre el elemento indicado para verlo.'],
  [/^volver|^←|^‹|^◀|^← /i, 'Vuelve a la pantalla o al periodo anterior.'],
  [/^(siguiente|próxima|▶|mostrar más)/i, 'Avanza al siguiente elemento o muestra más.'],
  [/^(hoy|esta semana)$/i, 'Vuelve a la fecha o semana actual.'],
  [/^escanear|^hacer foto|^📷|^subir imagen|^elegir (archivo|imagen)/i, 'Sube una foto o un archivo para que la web lea sus datos o lo guarde.'],
  [/^conciliar/i, 'Empareja automáticamente los movimientos del banco con los pagos y gastos de la web.'],
  [/^vincular|^enlazar|^enlace$/i, 'Enlaza este elemento con otro relacionado.'],
  [/^buscar/i, 'Busca coincidencias con los datos indicados.'],
  [/^deshacer|^↶/i, 'Deshace el último cambio hecho.'],
  [/^enviar/i, 'Envía lo indicado a su destinatario.'],
  [/^entrar$/i, 'Inicia sesión con el correo y la contraseña escritos.'],
  [/^cerrar sesión/i, 'Cierra tu sesión en este navegador.'],
  [/^copiar enlace/i, 'Copia el enlace al portapapeles para compartirlo.'],
  [/^marcar (pagados|revisados|para revisar)/i, 'Cambia el estado de los elementos seleccionados.'],
  [/^todos$/i, 'Muestra todos los elementos, sin filtrar.'],
  [/^⚙ listas/i, 'Abre las listas que alimentan los desplegables de esta pantalla.'],
  [/^⧉/i, 'Abre esta pantalla en una ventana nueva.'],
  [/^\?/i, 'Explica cómo funciona esta pantalla.'],
  [/^(▲|▼|↑|↓|↔)$/, 'Cambia el orden o la posición de este elemento.'],
  [/^(−|-)$/, 'Quita uno o reduce (zoom).'],
  [/^(💬)$/, 'Abre o añade comentarios.'],
  [/^⛓$/, 'Muestra o crea el enlace con otro registro.'],
  [/^(↗)$/, 'Abre en una pestaña nueva.'],
];

const texto = (el) => (el.getAttribute('aria-label') || el.textContent || el.value || '').replace(/\s+/g, ' ').trim();

export function descripcion(el) {
  const propia = el.dataset.ayuda || el.dataset.ayudaOrig || el.getAttribute('title');
  if (propia && propia.trim()) return propia.trim();
  const t = texto(el); if (!t) return '';
  for (const [re, d] of DICCIONARIO) if (re.test(t)) return d;
  return `Botón «${t.length > 40 ? t.slice(0, 40) + '…' : t}»: haz clic para hacer lo que indica su texto.`;
}

let tip; let timer; let actual = null;
function ocultar() {
  clearTimeout(timer); timer = null;
  if (tip) { tip.classList.remove('visible'); tip.textContent = ''; }
  if (actual) { if (actual.dataset.ayudaOrig !== undefined) { actual.setAttribute('title', actual.dataset.ayudaOrig); delete actual.dataset.ayudaOrig; } actual = null; }
}
function mostrar(el) {
  const d = descripcion(el); if (!d || !el.isConnected) return;
  if (!tip) { tip = document.createElement('div'); tip.className = 'ayuda-boton'; tip.setAttribute('role', 'tooltip'); document.body.append(tip); }
  tip.textContent = d; tip.classList.add('visible');
  const r = el.getBoundingClientRect(); const w = tip.offsetWidth; const hh = tip.offsetHeight;
  const x = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  const y = r.bottom + 8 + hh > window.innerHeight ? Math.max(8, r.top - hh - 8) : r.bottom + 8;
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}
const SEL = 'button, a.btn, [role="button"], input[type="button"], input[type="submit"], summary, .ac-tog';

export function iniciarAyudaBotones() {
  if (window.__ayudaBotones) return; window.__ayudaBotones = true;
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const el = e.target.closest?.(SEL);
    if (el === actual) return;
    ocultar();
    if (!el || el.disabled && !el.title) return;
    actual = el;
    const t = el.getAttribute('title'); if (t) { el.dataset.ayudaOrig = t; el.removeAttribute('title'); } // que el aviso nativo (1 s) no se adelante
    timer = setTimeout(() => mostrar(el), ESPERA_MS);
  });
  document.addEventListener('pointerout', (e) => { if (actual && !actual.contains(e.relatedTarget)) ocultar(); });
  document.addEventListener('pointerdown', ocultar, true);
  document.addEventListener('keydown', ocultar, true);
  document.addEventListener('scroll', ocultar, true);
}
