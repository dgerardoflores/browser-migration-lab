# Browser Migration Lab
## Pruebas reproducibles de migraciones de datos en aplicaciones web

**Tipo** Propuesta técnica de investigación y diseño  
**Fecha** 16 de diciembre de 2026  
**Estado** Diseño propuesto, pendiente de experimentación

### Resumen

Las aplicaciones web que conservan datos en el navegador deben evolucionar su estructura mientras algunos usuarios mantienen versiones antiguas de la aplicación o conexiones abiertas. Una actualización puede bloquearse, fallar o completar sus operaciones y aun así dejar datos que la aplicación interpreta incorrectamente. Este trabajo propone Browser Migration Lab, un entorno de pruebas para ejecutar migraciones de IndexedDB sobre estados históricos sintéticos, controlar escenarios de concurrencia y verificar invariantes definidos por el equipo. La propuesta combina navegadores reales, adaptadores de aplicación y reportes reproducibles. Se plantea una evaluación comparativa frente a pruebas manuales y herramientas existentes. Aún no se presentan resultados experimentales ni se afirma que la solución sea inédita.

**Palabras clave** IndexedDB, migraciones, pruebas de software, concurrencia, aplicaciones web, persistencia local.

### 1. Introducción

Las aplicaciones con funcionamiento sin conexión, editores y herramientas colaborativas pueden mantener información en IndexedDB durante largos períodos. Una persona puede regresar después de varias versiones de la aplicación. El código debe reconocer el estado almacenado y transformarlo sin violar las reglas del producto.

IndexedDB proporciona transacciones y cambios de versión. La apertura de una versión superior puede quedar bloqueada mientras otras conexiones mantengan abierta la base. La especificación define los eventos y las transacciones de actualización que permiten manejar ese proceso [1, 2]. La atomicidad de una transacción protege sus operaciones dentro de sus límites. Una transformación que termina correctamente puede seguir siendo incorrecta desde el punto de vista del negocio.

Por ejemplo, una aplicación que divide un registro de contacto en dos tablas puede finalizar su transacción y perder la relación entre un contacto y sus pedidos. Una prueba que solo comprueba que la base abre no detectará ese defecto.

### 2. Problema y evidencia

Se distinguen cuatro clases de fallos.

1. **Compatibilidad histórica.** Un usuario salta versiones y encuentra campos ausentes, valores antiguos o índices distintos.
2. **Concurrencia entre contextos.** Una pestaña conserva una conexión mientras otra solicita una actualización. El evento `blocked` permite observar el bloqueo y `versionchange` permite reaccionar en conexiones existentes [1, 2].
3. **Integridad del dominio.** Una migración puede eliminar referencias, duplicar identificadores o modificar importes aunque termine sin errores técnicos.
4. **Recuperación.** Una aplicación debe manejar abortos y reinicios sin informar éxito prematuramente. La recuperación depende de qué se escribió y de los límites transaccionales.

Los reportes públicos de RxDB y Firebase documentan dificultades concretas relacionadas con cambios de almacenamiento y entornos de ejecución [3, 4]. Una discusión en Stack Overflow ilustra dudas sobre conexiones bloqueadas [5]. Son ejemplos históricos de problemas, algunos ya cerrados. No permiten estimar su frecuencia actual ni afirmar que todas las aplicaciones estén afectadas.

### 3. Trabajo relacionado

Dexie permite definir versiones y funciones de actualización [6]. RxDB documenta migraciones de almacenamiento y ofrece mecanismos propios de migración [7]. Estas herramientas pueden formar parte de la aplicación que se prueba.

fake-indexeddb implementa IndexedDB en memoria para pruebas en JavaScript. Su documentación compara resultados de pruebas de plataforma con navegadores reales y muestra que existen diferencias de cobertura [8]. Playwright permite ejecutar pruebas con Chromium, Firefox y WebKit [9]. Su WebKit no equivale a certificar el comportamiento de cada versión de Safari.

Estas herramientas permiten construir soluciones útiles hoy. La hipótesis de este trabajo es que una capa especializada en preparar estados históricos, coordinar contextos y verificar invariantes reduciría el esfuerzo de escribir dichas pruebas. La ventaja deberá medirse frente a una implementación manual equivalente.

### 4. Preguntas de investigación

- ¿Cuántos defectos de migración conocidos detecta el entorno bajo escenarios controlados?
- ¿Cuánto esfuerzo requiere integrar una migración existente?
- ¿Qué fallos aparecen únicamente al ejecutar en navegadores reales?
- ¿Con qué frecuencia las pruebas generan resultados ambiguos o falsos positivos?

### 5. Diseño de la solución

Se propone una biblioteca de pruebas con cuatro componentes.

**Preparador de estados.** Crea una base aislada con una versión histórica y carga datos sintéticos. Los datos incluyen registros vacíos, límites y relaciones relevantes. Cada ejecución conserva la semilla y la versión del generador.

**Ejecutor de escenarios.** Invoca el código real de migración mediante un adaptador. Coordina apertura y cierre de conexiones, actualizaciones y abortos controlados. Las pestañas de un escenario comparten el mismo contexto de navegador y origen. Cada prueba utiliza una base exclusiva.

**Verificador de invariantes.** Compara el estado inicial y final mediante reglas declaradas por el equipo. Puede comprobar conservación de identificadores, unicidad, referencias y totales. Una reducción del número de registros solo será un error si contradice la transformación esperada.

**Reporte.** Registra versiones, escenario, semilla, navegador, pasos y aserciones fallidas. Por defecto evita guardar datos de usuario. Una semilla reproduce entradas y decisiones controladas, aunque no garantiza reproducir toda la planificación interna del navegador.

La siguiente API es ilustrativa y todavía no corresponde a un paquete publicado.

```ts
await testMigration({
  from: 1,
  to: 3,
  seed: 1842,
  createOldDatabase,
  runApplicationUpgrade,
  verify: async ({ before, after }) => {
    assertSameOrderIds(before, after);
    assertValidCustomerReferences(after);
  }
});
```

El adaptador debe ejecutar la misma ruta de actualización que la aplicación. Si el producto salta directamente de la versión 1 a la 3, la prueba debe hacerlo también. Ejecutar 1 → 2 → 3 por separado es un escenario adicional y puede producir un resultado distinto.

### 6. Escenarios iniciales

| Escenario | Preparación | Resultado esperado |
|---|---|---|
| Actualización histórica | Base en versión anterior | Invariantes satisfechos tras la actualización |
| Salto de versiones | Base antigua y código actual | Ruta real de actualización completada |
| Conexión abierta | Segunda pestaña conserva conexión | Bloqueo observable y progreso tras cerrar la conexión |
| Aborto controlado | Abortar una transacción de actualización | Verificar el estado anterior conforme a las garantías transaccionales |
| Datos límite | Campos ausentes y valores extremos | Resultado válido o error explícito según la política del producto |

El escenario de bloqueo necesita límites de tiempo y limpieza de conexiones. Un aborto provocado por la prueba no reproduce por completo una caída del dispositivo. Las garantías de durabilidad ante fallos de energía quedan fuera del alcance inicial.

### 7. Evaluación propuesta

Se seleccionarán aplicaciones públicas con migraciones de IndexedDB y versiones históricas disponibles. Se documentarán criterios de inclusión, revisiones exactas y licencias. Se comenzará con tres aplicaciones y se ampliará la muestra si la integración resulta viable.

Para cada aplicación se prepararán pruebas equivalentes con herramientas existentes y con el prototipo. Se introducirán defectos controlados, como omitir un campo obligatorio o romper una referencia. Los defectos reales encontrados se reportarán por separado.

Se medirán el tiempo de integración, los defectos detectados sobre los introducidos, los falsos positivos revisados manualmente, el tiempo de ejecución y la tasa de reproducciones exitosas. Se publicarán scripts, versiones y casos sintéticos cuando las licencias lo permitan. Las comparaciones usarán las mismas aserciones y escenarios.

Como criterio inicial de continuidad se propone lograr integraciones externas reproducibles y demostrar una reducción del trabajo de preparación frente a la línea base. Los umbrales se fijarán antes del experimento. Una prueba aprobada solo aporta evidencia para los escenarios y navegadores ejecutados.

### 8. Limitaciones y riesgos

La herramienta no puede inferir por sí sola todas las reglas del negocio. Las migraciones cifradas, los conflictos con servidores y las políticas de expulsión del navegador requieren adaptadores o escenarios adicionales. Una simulación en memoria no reproduce cuotas ni comportamientos reales de almacenamiento.

La automatización entre pestañas puede introducir inestabilidad en CI. Se conservarán trazas y se distinguirán fallos del producto, del entorno y resultados inconclusos. Los datos de producción no se requieren para el diseño inicial.

La propuesta puede aportar poco valor si una aplicación tiene pocas migraciones o si sus pruebas existentes ya cubren estos casos. La adopción deberá comprobarse con mantenedores externos.

### 9. Conclusión

Browser Migration Lab propone reunir escenarios históricos, concurrencia observable e invariantes de dominio en pruebas reproducibles para IndexedDB. El siguiente paso es construir un prototipo limitado y compararlo con pruebas escritas directamente sobre las herramientas existentes. El valor del proyecto dependerá de resultados verificables y de su utilidad para equipos externos.

### Referencias

1. W3C. [Indexed Database API 3.0](https://www.w3.org/TR/IndexedDB-3/). Borrador de trabajo consultado el 16 de diciembre de 2026.
2. MDN. [Using IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB).
3. RxDB. [Issue 5565](https://github.com/pubkey/rxdb/issues/5565). Reporte histórico de migración con IndexedDB.
4. Firebase JS SDK. [Issue 631](https://github.com/firebase/firebase-js-sdk/issues/631). Reporte histórico de migración de almacenamiento en iframe.
5. Stack Overflow. [IndexedDB blocked due to readwrite or versionchange](https://stackoverflow.com/questions/39997018/is-there-any-way-to-detect-that-indexed-db-is-blocked-due-readwrite-or-versionch).
6. Dexie. [Version.upgrade()](https://dexie.org/docs/Version/Version.upgrade()).
7. RxDB. [Migration Storage](https://rxdb.info/migration-storage.html).
8. [fake-indexeddb](https://github.com/dumbmatter/fakeIndexedDB). Documentación y comparación de pruebas de plataforma.
9. Playwright. [Browsers](https://playwright.dev/docs/browsers).
