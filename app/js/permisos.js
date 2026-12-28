// Catálogo de permisos que se pueden dar a cada rol (la matriz se edita en Usuarios > Permisos de los roles).
// Cada permiso se guarda en la tabla rol_permisos como (rol, permiso, alcance, editar). La base de datos aplica los
// mismos permisos en sus políticas de seguridad: aquí solo se decide qué pestañas y botones se enseñan.
//
// tipo del permiso (qué niveles se pueden elegir):
//   'propio' -> sin acceso · ver asignados · editar asignados · ver todo · editar todo   (asignados = lo asignado a su ficha de profesora)
//   'todo'   -> sin acceso · ver · editar
//   'ver'    -> sin acceso · ver
//   'si'     -> no · sí
export const GRUPOS_PERMISOS = [
  { grupo: 'Academia', icono: '🎓', items: [
    { k: 'ac_resumen', n: 'Resumen', t: 'Resumen', tipo: 'ver' },
    { k: 'ac_alumnos', n: 'Alumnos', t: 'Alumnos — Fichas de alumnos e importación', tipo: 'todo' },
    { k: 'ac_pagos', n: 'Pagos', t: 'Pagos — Cuotas, DNI e IBAN de las familias', tipo: 'todo', dinero: true },
    { k: 'ac_remesas', n: 'Remesas', t: 'Remesas', tipo: 'todo', dinero: true },
    { k: 'ac_seguimiento', n: 'Seguimiento', t: 'Seguimiento — Captación y anotaciones de alumnos', tipo: 'propio' },
    { k: 'ac_tutorias', n: 'Tutorías', t: 'Tutorías', tipo: 'propio' },
    { k: 'ac_bajas', n: 'Bajas', t: 'Bajas', tipo: 'todo' },
    { k: 'ac_grupos', n: 'Grupos', t: 'Grupos — Grupos y sus alumnos', tipo: 'propio' },
    { k: 'ac_calendario', n: 'Horarios y calendario', t: 'Horarios y calendario — Franjas, parrilla, profesoras, aulas y calendario anual', tipo: 'propio' },
    { k: 'ac_recogidas', n: 'Autorizaciones', t: 'Autorizaciones — Recogidas (con sus pagos y documentos), extraescolares y salidas', tipo: 'todo' },
    { k: 'ac_tareas', n: 'Agenda y tareas', t: 'Agenda y tareas — Asignadas: las suyas, las que creó y las de quien se lo permita en «Agenda: quién ve las tareas de quién». Las de dinero, solo con permiso de Pagos. La reunión de Profesoras la ve cualquiera con acceso a la Agenda.', tipo: 'propio' },
    { k: 'ac_reuniones', n: 'Reuniones', t: 'Reuniones — Reuniones de Coordinación y otras, en la Agenda', tipo: 'todo' },
    { k: 'ac_biblioteca', n: 'Stocks', t: 'Stocks — Biblioteca, mascotas y merchandising', tipo: 'todo' },
    { k: 'ac_documentos', n: 'Protocolos', t: 'Protocolos — Ver: leerlos · Editar: crear y modificar protocolos y fichas', tipo: 'todo' },
    { k: 'ac_fichas', n: 'Fichas de protocolos', t: 'Fichas de protocolos — Asignadas: las que rellenó la persona · Todo: las de todos, también las confidenciales', tipo: 'propio' },
    { k: 'ac_programaciones', n: 'Programaciones', t: 'Programaciones — Carpetas de OneDrive: ver, descargar y subir · Editar: crear carpetas', tipo: 'todo' },
    { k: 'ac_formularios', n: 'Formularios', t: 'Formularios — Respuestas de las familias y su procesado', tipo: 'todo' },
  ] },
  { grupo: 'Teachers', icono: '👩‍🏫', items: [
    { k: 'ac_portal', n: 'Documentos del equipo', t: 'Documentos del equipo — Nóminas, contratos y certificados · Asignados: los suyos · Todo: los de todos', tipo: 'propio', dinero: true },
    { k: 'tr_contrato', n: 'Contrato y fichaje', t: 'Contrato y fichaje — Asignados: fichar y ver los suyos · Todo: ver y corregir los de todos', tipo: 'propio' },
    { k: 'tr_horas', n: 'Bolsa de horas', t: 'Bolsa de horas', tipo: 'propio' },
  ] },
  { grupo: 'Alumnos y familias', icono: '🧒', items: [
    { k: 'al_ficha', n: 'Ficha del alumno', t: 'Ficha del alumno — Vista completa · Asignados: sus alumnos, los de sus grupos y tutorías', tipo: 'propio' },
    { k: 'al_notas', n: 'Notas', t: 'Notas — Evaluaciones', tipo: 'propio' },
    { k: 'al_tareas', n: 'Tareas extra', t: 'Tareas extra — Tareas extra y material didáctico', tipo: 'propio' },
    { k: 'al_informes', n: 'Informes', t: 'Informes — Informes y notas de las profesoras', tipo: 'propio' },
    { k: 'al_comunicaciones', n: 'Comunicaciones', t: 'Comunicaciones — Con las familias', tipo: 'propio' },
    { k: 'al_documentos', n: 'Documentación familias', t: 'Documentación familias — DNI, autorizaciones…', tipo: 'propio' },
    { k: 'al_actividades', n: 'Actividades', t: 'Actividades — Actividades y apuntados', tipo: 'todo' },
    { k: 'al_ofertas', n: 'Ofertas', t: 'Ofertas — Promociones y precios especiales para imprimir o enseñar', tipo: 'todo' },
    { k: 'al_studyclub', n: 'Study Club', t: 'Study Club — Sesiones, apuntados y asistencia; la profesora de una sesión puede editar su temario y asistencia', tipo: 'todo' },
    { k: 'al_teens', n: 'TEENS Championship', t: 'TEENS Championship — Clasificación de los test de inglés', tipo: 'todo' },
    { k: 'al_business', n: 'Business', t: 'Business — Alumnos de empresa: informe de progreso, pruebas y asistencia FUNDAE', tipo: 'propio' },
  ] },
  { grupo: 'Contabilidad', icono: '💶', items: [
    { k: 'fact', n: 'Contabilidad', t: 'Contabilidad — Panel, Gastos, Ingresos, Balance, Facturación, Control y Listados', tipo: 'todo', dinero: true },
    { k: 'escaner', n: 'Escáner de gastos', t: 'Escáner de gastos — Solo añade gastos, que quedan pendientes de revisar', tipo: 'si' },
  ] },
];
export const TODOS_PERMISOS = GRUPOS_PERMISOS.flatMap((g) => g.items);
export const PERMISO = Object.fromEntries(TODOS_PERMISOS.map((p) => [p.k, p]));

// valor de cada celda de la matriz: '' = sin acceso, 'propio:0' = ver asignados, 'propio:1' = editar asignados, 'todo:0' = ver todo, 'todo:1' = editar todo
export const OPCIONES = {
  propio: [['', 'Sin acceso'], ['propio:0', 'Ver asignados'], ['propio:1', 'Editar asignados'], ['todo:0', 'Ver todo'], ['todo:1', 'Editar todo']],
  todo: [['', 'Sin acceso'], ['todo:0', 'Ver'], ['todo:1', 'Editar']],
  ver: [['', 'Sin acceso'], ['todo:0', 'Ver']],
  si: [['', 'No'], ['todo:1', 'Sí']],
};
export const celda = (fila) => (fila ? `${fila.alcance}:${fila.editar ? 1 : 0}` : '');
export const aFila = (valor) => { const [alcance, e] = valor.split(':'); return { alcance, editar: e === '1' }; };

// Valores recomendados de cada rol (los mismos que siembra la migración 0105). El administrador no se guarda: siempre tiene todo.
const ACADEMIA = ['ac_alumnos', 'ac_pagos', 'ac_remesas', 'ac_seguimiento', 'ac_tutorias', 'ac_bajas', 'ac_grupos', 'ac_calendario', 'ac_recogidas', 'ac_tareas', 'ac_reuniones', 'ac_biblioteca', 'ac_documentos', 'ac_fichas', 'ac_programaciones', 'ac_formularios'];
const todoEdita = (ks) => Object.fromEntries(ks.map((k) => [k, 'todo:1']));
const ALUMNOS = ['al_ficha', 'al_notas', 'al_tareas', 'al_informes', 'al_comunicaciones', 'al_documentos', 'al_actividades', 'al_ofertas', 'al_studyclub', 'al_teens', 'al_business'];
export const RECOMENDADOS = {
  direccion: { ac_resumen: 'todo:0', ...todoEdita(ACADEMIA), ...todoEdita(ALUMNOS), ac_portal: 'todo:1', tr_contrato: 'todo:1', tr_horas: 'todo:1', escaner: 'todo:1' },
  coordinacion: { ac_resumen: 'todo:0', ...todoEdita(ACADEMIA.filter((k) => !['ac_pagos', 'ac_remesas'].includes(k))), ac_tareas: 'propio:1', ...todoEdita(ALUMNOS), ac_portal: 'propio:0', tr_contrato: 'propio:0', tr_horas: 'propio:0' },
  // profesora: lo de sus alumnos (sin la documentación de las familias, que lleva DNI)
  profesora: { ac_fichas: 'propio:1', ac_tareas: 'propio:1', ac_grupos: 'propio:0', ac_calendario: 'todo:0', ac_tutorias: 'propio:1', ac_seguimiento: 'propio:1', ac_biblioteca: 'todo:1', ac_documentos: 'todo:0', ac_programaciones: 'todo:0', ac_portal: 'propio:0', tr_contrato: 'propio:0', tr_horas: 'propio:0',
    al_ficha: 'propio:0', al_notas: 'propio:1', al_tareas: 'propio:1', al_informes: 'propio:1', al_comunicaciones: 'propio:1', al_actividades: 'todo:0', al_ofertas: 'todo:0', al_studyclub: 'todo:0', al_teens: 'todo:1', al_business: 'propio:1' },
  escaner: { escaner: 'todo:1' },
};

// Construye la función de permisos del usuario actual a partir de su rol y de las filas de rol_permisos.
export function crearPermisos(rol, filas) {
  const admin = rol === 'admin';
  const mapa = new Map((filas || []).filter((f) => f.rol === rol).map((f) => [f.permiso, f]));
  const alcance = (k) => (admin ? 'todo' : mapa.get(k)?.alcance || null);
  return {
    alcance,
    ve: (k) => alcance(k) === 'todo',          // ve todo
    propio: (k) => alcance(k) === 'propio',    // solo lo suyo
    veAlgo: (k) => alcance(k) !== null,        // algo de acceso (lo suyo o todo)
    edita: (k) => admin || !!mapa.get(k)?.editar,
    algunoAcademia: () => admin || [...mapa.keys()].some((k) => k.startsWith('ac_') || k.startsWith('tr_') || k.startsWith('al_')), // Academia, Trabajadores o Alumnos (para saber si es un usuario «solo escáner»)
  };
}
