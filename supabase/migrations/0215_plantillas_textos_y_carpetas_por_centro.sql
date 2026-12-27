-- (Aplicado el 27-dic con execute_sql; se guarda aquí como registro)
-- 1) Datos de Montcada para los documentos base (cabecera/pie) y textos exactos de los PDF originales (salida de menores y recogida Mas Rampinyo).
update public.centros set datos = jsonb_build_object('nombre_comercial','My English House Montcada','razon_social','MIMAG ENGLISH SL','cif','B22652960','direccion','Carrer Salvador Dalí, nº8','cp','08110','poblacion','Montcada i Reixac','telefono','627 056 862','email','montcada@myenglishhouseacademy.com') where nombre = 'MONTCADA';
update public.ac_plantillas set texto = $t$# AUTORIZACIÓN SALIDA DE MENORES DE LA ACADEMIA SIN ACOMPAÑAMIENTO
Yo, {{responsable}} madre/padre/tutor/a del alumno/a {{alumno}} con fecha de nacimiento {{fecha_nacimiento}} que cursa **{{nivel}}** en horario de {{horario}} en la academia *{{centro.nombre}}* ubicada en *{{centro.direccion}}, {{centro.cp}}, {{centro.poblacion}}*, durante el curso {{curso_barra}}, **AUTORIZO** a que mi hijo/a pueda salir solo/a los días que tenga clase de inglés. Adjunto copia de mi DNI por ambas caras.
En {{centro.poblacion}}, a {{dia}} de {{mes}} de {{anio}}
@firma FIRMA Y DNI DEL/DE LA RESPONSABLE:$t$
  where ambito = 'salidas' and nombre_archivo like 'AUTORIZACIÓN SALIDA DE MENORES%';
update public.ac_plantillas set titulo = 'Autorización de recogida en la escuela (Mas Rampinyo)', texto = $t$# AUTORIZACIÓN RECOGIDA ALUMNOS DE LA ESCUELA {{colegio}}
Yo, {{responsable}} madre/padre/tutor/a del alumno/a {{alumno}} con fecha de nacimiento {{fecha_nacimiento}} que cursa **{{nivel}}** en la academia *{{centro.nombre}}* ubicada en *{{centro.direccion}}, {{centro.cp}}, {{centro.poblacion}}*, durante el curso {{curso_barra}}, **AUTORIZO** al equipo de {{centro.nombre}} a recogerlo de la escuela {{colegio}} los días {{dias}} a las {{hora}} horas.
Datos de las personas responsables del centro para las recogidas de alumnos:
PAULA ALCALA MUÑOZ CON DNI 47237461S
MARIA LOPEZ GARCIA CON DNI 49219664D
MARIA GOMEZ PEÑAFIEL CON DNI 48743784E
En {{centro.poblacion}}, a {{dia}} de {{mes}} de {{anio}}
@firma FIRMA Y DNI DEL/DE LA RESPONSABLE:$t$
  where ambito = 'recogidas' and colegio = 'Mas Rampinyo';
-- 2) Carpetas enlazadas por centro: la clave lleva el centro («salidas--montcada»). Las que había eran de Montcada.
update public.ac_enlaces_carpeta set clave = clave || '--montcada' where clave not like '%--%';
