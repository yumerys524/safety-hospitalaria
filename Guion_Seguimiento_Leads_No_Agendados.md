# Guion de Seguimiento — Leads que dejaron contacto pero no agendaron

Uso interno. No compartir fuera del equipo de ventas.

**Cuándo usar este guion (distinto del `Guion_Ventas_Closer.md`):** el lead llenó el formulario de la web o dejó su información de contacto, pero nunca llegó a agendar la llamada. En el CRM (safetyhospitalaria.com/admin) esto corresponde al estado `nuevo` con una tarea de seguimiento vencida, o a un lead sin `next_follow_up_at` activo.

Objetivo de esta llamada: **no es cerrar la venta.** Es lograr que el lead agende, o directamente agendar ahí mismo si está listo. Si logras agendar, usa el `Guion_Ventas_Closer.md` para esa llamada.

---

## Antes de llamar

Revisa en el CRM (safetyhospitalaria.com/admin) los datos que el lead dejó: nombre, institución, interés, fuente (`source`). Entra con esa información ya en mente.

---

## 1. Apertura (10-15 seg)

> "Hola [nombre], soy [tu nombre], del equipo de Seguridad y Safety Hospitalaria. Te contacto porque dejaste tu información interesado/a en el programa para tu equipo — ¿tienes un minuto?"

Si no recuerda o pregunta qué programa:

> "Es el programa de capacitación en seguridad hospitalaria que vimos en la página — vi que dejaste tus datos pero no llegaste a agendar la llamada, por eso te contacto directamente."

---

## 2. Reconectar con el interés

> "Cuéntame rápido — ¿qué fue lo que te hizo dejar tus datos? ¿Es algo que están necesitando ahora en su institución, o estabas explorando opciones?"

Escucha más de lo que hablas. Anota en el CRM (campo notas del lead):
- Tipo de institución (hospital, clínica, empresa de seguridad)
- Tamaño aproximado del equipo
- Urgencia real (incidente reciente, auditoría, requisito)

---

## 3. Por qué no agendó

> "¿Qué te detuvo de agendar la llamada? Para ver si te puedo ayudar a resolverlo ahora mismo."

### "Se me olvidó / estaba ocupado"
> "Totalmente entendible. En lugar de que busques otro hueco, ¿qué día de esta semana te sirve? Yo mismo te lo agendo ahora."

### "No estoy seguro si aplica para mi equipo"
> "El programa se ajusta según el tamaño del equipo — desde grupos pequeños hasta redes hospitalarias completas. ¿Cuántas personas estarían involucradas en tu caso?"

### "Necesito ver el precio primero"
> "Sin problema. La inversión va desde los $3,000 hasta los $8,000 por cohorte, según el tamaño y alcance — pero en la llamada te armamos la cotización exacta para tu caso, sin compromiso. ¿Agendamos 20 minutos para eso?"

### "Tengo que consultarlo con alguien más"
> "Perfecto, eso es justo lo que resolvemos en la llamada — te dejamos con la información y los números listos para presentar internamente. ¿Agendamos y así llegas con todo armado a esa conversación?"

### "No sé si realmente lo necesito"
> "Entiendo. Dime algo — ¿han tenido algún incidente, inspección, o preocupación reciente que los hizo buscar esto en primer lugar?" (reconectar con el dolor original)

---

## 4. Cierre para agendar

> "Perfecto [nombre], te propongo esto: agendamos 20-25 minutos con nuestro equipo donde revisamos tu caso específico, te explicamos cómo funciona el programa de 9 semanas, y te damos una cotización exacta. Cero compromiso de tu parte. ¿Te sirve más [opción día 1] o [opción día 2]?"

Al colgar:
1. Agenda la cita en el CRM (crea/actualiza la tarea de seguimiento con `next_follow_up_at`).
2. Cambia el estado del lead a `llamada agendada` si logró agendar, o deja una nota con la nueva fecha de reintento si no.
3. Envía confirmación por WhatsApp inmediatamente.

---

## 5. Si no contesta

**Buzón de voz:**
> "Hola [nombre], soy [tu nombre] de Seguridad y Safety Hospitalaria. Vi que dejaste tu interés en el programa para tu equipo y quería darte seguimiento personalmente. Te voy a escribir por WhatsApp para coordinar."

**WhatsApp de respaldo:**
> "Hola [nombre], soy [tu nombre] de Seguridad y Safety Hospitalaria. Vi que dejaste tu información interesado/a en el programa para tu equipo. Te llamé pero no te encontré — ¿tienes 20 min esta semana para platicar y ver si aplica para tu caso? Dime qué día te queda mejor."

Registra el intento como actividad en el CRM aunque no haya contestado.

---

## Recordatorios rápidos

- Si el lead muestra urgencia real (incidente, auditoría, requisito legal), prioriza y ofrece el horario más próximo disponible.
- Nunca mencionar documentos de política interna de ningún empleador como contenido del curso.
- Usa lenguaje neutro en género para referirte al equipo del lead, salvo que la persona use un género específico primero.
- Si el lead viene de un afiliado (ej. referido con `?ref=`), confírmalo en el campo `source` y no lo cambies.
- Registra siempre la llamada o intento en el CRM antes de pasar al siguiente lead.
