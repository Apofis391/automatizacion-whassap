function clean(value) {
  const text = String(value ?? '').trim();
  return text.length ? text : null;
}

function formatDidacticRequestMessage(params) {
  const instituteName = clean(params?.instituteName) || 'INTEC';
  const teacherName = clean(params?.teacherName) || '[Nombre del Docente]';
  const courseName = clean(params?.courseName) || '[Nombre del Curso/Materia]';
  const presentationTemplateLink = clean(params?.presentationTemplateLink) || '[Insertar link de Formato Presentación INTEC]';
  const dueDate = clean(params?.dueDate) || '[Día/Mes/Año]';
  const senderPhone = clean(params?.senderPhone) || '0998012988';

  const lines = [];
  lines.push(`Asunto: Solicitud de Material Didáctico - Curso: ${courseName}`);
  lines.push('');
  lines.push(`Estimado/a ${teacherName},`);
  lines.push('');
  lines.push('Espero que se encuentre muy bien.');
  lines.push(`Le escribo para solicitar su valioso apoyo con la preparación y actualización del material académico de la materia ${courseName}.`);
  lines.push(`Con el objetivo de mantener la excelencia y uniformidad visual de nuestra institución, le solicitamos organizar el contenido bajo los siguientes parámetros:`);
  lines.push('');
  lines.push('1. Estructura de Contenidos');
  lines.push('El material debe organizarse en 8 semanas, utilizando una carpeta independiente para cada semana. Dentro de cada carpeta, se deben incluir:');
  lines.push('· Presentaciones (en el formato institucional).');
  lines.push('· Libros y recursos de apoyo.');
  lines.push('· Videos complementarios.');
  lines.push('· Actividades de Aprendizaje Colaborativo.');
  lines.push('');
  lines.push('2. Video Introductorio');
  lines.push('Le solicitamos realizar un video de presentación de la asignatura con una duración de 4 a 8 minutos. El video debe cubrir:');
  lines.push('· Introducción a la materia.');
  lines.push('· Objetivos de aprendizaje.');
  lines.push('· Conceptos básicos.');
  lines.push('· Resultados del aprendizaje esperados.');
  lines.push('');
  lines.push('Alternativas para la creación del video:');
  lines.push('· Herramientas digitales: Microsoft Teams, Zoom o la herramienta de su preferencia para capturar la pantalla.');
  lines.push('· Solo audio: puede grabar únicamente el audio y sincronizarlo posteriormente con las diapositivas.');
  lines.push('· Privacidad: no es obligatorio grabar su rostro; lo primordial es que se escuche su explicación mientras se visualiza el material.');
  lines.push(`· Grabación en sitio: si desea asistencia técnica, puede coordinar una grabación en las instalaciones de ${instituteName}.`);
  lines.push('');
  lines.push('Nota: La estética del video (fondo o diapositivas utilizadas) debe ser coherente con el formato de presentaciones institucional.');
  lines.push('');
  lines.push('3. Pautas para Presentaciones');
  lines.push(`Formato / plantilla: ${presentationTemplateLink}`);
  lines.push('Por favor, siga estas directrices visuales:');
  lines.push('· Portadas: utilizar exclusivamente la diapositiva de portada indicada.');
  lines.push('· Contenido extenso: para imágenes grandes o videos, emplear la diapositiva de espacio amplio.');
  lines.push('· Contenido breve: para textos cortos o imágenes pequeñas, usar la diapositiva de espacio reducido.');
  lines.push('· Identidad visual: no opacar ni tapar el fondo de la letra “E”; el texto o imagen debe colocarse siempre al lado derecho.');
  lines.push('· Cierre: utilizar la diapositiva de cierre oficial al finalizar cada presentación.');
  lines.push('');
  lines.push('4. Documentación Administrativa');
  lines.push('Finalmente, le solicitamos incluir los siguientes documentos debidamente actualizados:');
  lines.push('· Sílabo de la materia: actualizado y firmado.');
  lines.push('· PEA (Plan de Aprendizaje): actualizado y firmado.');
  lines.push('· Bibliografía: referencias preferiblemente de los últimos 5 años (salvo textos clásicos indispensables) y de acceso legal (open-access o con licencia institucional).');
  lines.push('');
  lines.push('Fecha de Entrega');
  lines.push(`Para asegurar la correcta implementación en la plataforma, le agradecería contar con este material a más tardar el día ${dueDate}.`);
  lines.push('');
  lines.push(`Cualquier duda o requerimiento técnico, estoy a su entera disposición. Puede responder a este mensaje o comunicarse directamente a mi número: ${senderPhone}.`);
  lines.push('');
  lines.push('Agradezco de antemano su colaboración y compromiso con la calidad académica.');
  lines.push('Atentamente,');
  lines.push(instituteName);

  return lines.join('\n');
}

module.exports = {
  formatDidacticRequestMessage
};
