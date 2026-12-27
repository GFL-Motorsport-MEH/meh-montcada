-- Documentos base rellenables: el texto de la plantilla con huecos {{…}} que se rellenan con los datos del alumno (o se imprimen en blanco)
-- y del centro. centro_id vacío = sirve para todos los centros; colegio = solo para ese colegio (p. ej. la recogida de Mas Rampinyo).
alter table public.ac_plantillas add column if not exists texto text;
alter table public.ac_plantillas add column if not exists centro_id uuid references public.centros(id);
alter table public.ac_plantillas add column if not exists colegio text;
-- datos de cada centro para los documentos (razón social, dirección, población, teléfono, email, web, CIF)
alter table public.centros add column if not exists datos jsonb not null default '{}'::jsonb;

-- textos iniciales (borrador para revisar con los PDF originales; se editan desde «📄 Documentos base»)
update public.ac_plantillas set centro_id = (select id from public.centros where nombre = 'MONTCADA'), colegio = 'Mas Rampinyo', titulo = 'Autorización de recogida en el colegio (Mas Rampinyo)', texto = $t$# AUTORIZACIÓN DE RECOGIDA EN EL COLEGIO
Yo, {{responsable}}, con DNI {{dni_responsable}}, como padre / madre / tutor legal del alumno/a {{alumno}}, de {{clase}} del colegio {{colegio}},
AUTORIZO al personal de {{centro.nombre}} a recoger a mi hijo/a en el colegio {{colegio}} los días {{dias}} a las {{hora}} para acompañarlo/a hasta la academia ({{centro.direccion}}, {{centro.poblacion}}) a su clase de inglés durante el curso {{curso}}.
> Adjunto una copia del DNI del padre / madre / tutor legal que firma.
Teléfono de contacto: {{telefono}}        Email: {{email}}
En {{centro.poblacion}}, a {{fecha}}
@firma Firma del padre / madre / tutor legal$t$
  where ambito = 'recogidas' and texto is null;
update public.ac_plantillas set activa = false where ambito = 'extraescolares' and nombre_archivo = 'AUTORIZACIÓN RECOGIDA MAS RAMPINYO.pdf';
update public.ac_plantillas set texto = $t$# AUTORIZACIÓN DE SALIDA DE MENORES DE LA ACADEMIA SIN ACOMPAÑAMIENTO
Yo, {{responsable}}, con DNI {{dni_responsable}}, como padre / madre / tutor legal del alumno/a {{alumno}}, nacido/a el {{fecha_nacimiento}}, que asiste a clases de inglés en {{centro.nombre}} ({{centro.direccion}}, {{centro.poblacion}}) durante el curso {{curso}}:
[{{marca_sola}}] AUTORIZO a mi hijo/a a salir solo/a de la academia al terminar su clase.
[{{marca_persona}}] AUTORIZO a {{persona}} ({{parentesco}}), con teléfono {{telefono_persona}}, a recoger a mi hijo/a al terminar su clase.
Días: {{dias}}        Hora de salida: {{hora}}
Desde el momento en que el alumno/a sale de las instalaciones de la academia, {{centro.razon_social}} queda exenta de cualquier responsabilidad.
Teléfono de contacto: {{telefono}}        Email: {{email}}
En {{centro.poblacion}}, a {{fecha}}
@firma Firma del padre / madre / tutor legal$t$
  where ambito = 'salidas' and texto is null and nombre_archivo like 'AUTORIZACIÓN SALIDA DE MENORES%';
update public.ac_plantillas set texto = $t$# AUTORIZACIÓN DE SALIDAS DEL CENTRO
Yo, {{responsable}}, con DNI {{dni_responsable}}, como padre / madre / tutor legal del alumno/a {{alumno}},
AUTORIZO a mi hijo/a a participar en las salidas y actividades fuera de las instalaciones que organice {{centro.nombre}} durante el curso {{curso}}, acompañado/a en todo momento por el profesorado de la academia.
Actividad / destino: ______________________________        Fecha: ______________
Teléfono de contacto: {{telefono}}
En {{centro.poblacion}}, a {{fecha}}
@firma Firma del padre / madre / tutor legal$t$
  where nombre_archivo = 'AUTORIZACION SALIDAS DEL CENTRO.pdf' and texto is null;
update public.ac_plantillas set texto = $t$# AUTORIZACIÓN DE PUBLICACIÓN DE IMÁGENES (DÍAS ESPECIALES)
Yo, {{responsable}}, con DNI {{dni_responsable}}, como padre / madre / tutor legal del alumno/a {{alumno}}:
[{{marca_rrss_si}}] SÍ autorizo        [{{marca_rrss_no}}] NO autorizo
a {{centro.nombre}} a publicar fotografías y vídeos de mi hijo/a tomados en los días especiales (fiestas, Halloween, Navidad, fin de curso…) en sus redes sociales y en su web, solo para dar a conocer las actividades de la academia.
En {{centro.poblacion}}, a {{fecha}}
@firma Firma del padre / madre / tutor legal$t$
  where nombre_archivo like 'autorización publicaciones%' and texto is null;
