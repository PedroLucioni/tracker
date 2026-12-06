# Revisión semanal de Tracker

Programá esta tarea todos los lunes a las 08:00 en `America/Argentina/Buenos_Aires`. Usá el plugin Tracker.

En cada ejecución:

1. Llamá a `get_overview` para obtener la fecha local. Revisá la última semana completa, de lunes a domingo. La semana siguiente a la revisada es la que corresponde planificar.
2. Para entrenamiento y comidas, llamá a `get_weekly_review` con el lunes revisado y el `kind` correspondiente. Si ya hay una revisión del agente, conservá su plan y revisión. Si falta la revisión automática, informalo y omití las escrituras de esa categoría.
3. Consultá los planes activos de la semana revisada y de la siguiente mediante `get_training_plan` y `get_meal_plan`. Leé los registros de la semana revisada con `list_workouts` o `list_meals`. Si aparece `next_offset`, solicitá las páginas que falten antes de calcular conclusiones o copiar un plan.
4. Resumí el cumplimiento automático, los datos ausentes y las causas respaldadas por los registros. Si el plan siguiente hay que crearlo o ajustarlo, conservá las metas y estructura confirmadas. En entrenamiento, revisá las series, carga, RPE y notas reales. Evitá sumar una segunda progresión si el plan automático ya aplicó una. Para comidas, mantené el objetivo energético y macros actuales. Si hay datos insuficientes para justificar un cambio, conservá el plan existente.
5. Si hay un plan siguiente escrito por el usuario o el agente, respetalo. Si hay evidencia para un ajuste sobre un plan automático o para crear uno a partir de un plan previo completo, usá la herramienta `upsert_…_plan` correspondiente con el plan completo y `expected_plan_id` (ID del plan automático vigente o `null` si consultaste y no había plan). Si la herramienta devuelve un conflicto, volvé a consultar el plan y registrá la situación en el resumen.
6. Guardá la revisión del agente con `save_weekly_review`, usando el valor automático de `adherence` (incluido `null`) y el ID del plan siguiente si está confirmado. Guardá las observaciones y los motivos de los cambios en `summary` y `agent_notes`.
7. Informá los planes o revisiones efectivamente guardados. Si el plugin no está disponible, faltan permisos o hace falta confirmar una escritura, avisá qué quedó pendiente y dejá la propuesta para el chat. Nunca inventes datos ni confirmes una escritura que Tracker no haya devuelto como exitosa.
