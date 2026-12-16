# **\[Propuesta\] Presentaciones Dinámicas con IA en Tiempo Real**

**Tipo de Proyecto:** Proyecto Colaborativo / Hobby de Alto Impacto (Utilidad Real, Adopción Práctica y Atribución Técnica)  
**Estado:** Idea / Concepto Inicial (Diciembre 2026\)  
**Autores:** Jesús Rodolfo Gil Farías & Jeaneth Hernández R. (Jean)  
Ubicación: 04\_Proyectos\_Software\_e\_Investigacion\_IA / \[Notas Técnicas & GDD\] Arquitectura, Comparativas y Diseño

# **1\. Tesis Central y Problema que Resuelve**

Hoy en día la mayoría de herramientas de IA para presentaciones (Gamma, Tome, Copilot) automatizan la **creación previa** de diapositivas estáticas, pero la ejecución en vivo sigue siendo rígida y lineal (avanzar/retroceder slides). Cuando un ponente salta de un punto a otro, improvisa el orden del discurso o entra en una ronda de preguntas y respuestas (Q\&A), las diapositivas estáticas rompen el ritmo o obligan a buscar láminas manualmente.

**Propuesta de valor:** Pasar de *generar presentaciones con IA* a **presentar dinámicamente con IA**. El sistema escucha el discurso en tiempo real, interpreta la intención y el tema activo, y orquesta/ensambla visualmente las láminas, imágenes y respuestas respaldadas por una base de conocimiento de forma no lineal, dando la sensación de que la presentación se construye en vivo al ritmo de quien habla.

# **2\. Mecánica Funcional (Flujo de Uso)**

## **Fase A: Pre-cómputo y Base de Conocimiento (Antes de la charla)**

En lugar de depender exclusivamente de generación lenta durante el evento en vivo, el sistema prepara un **grafo de activos pre-generados** a partir del material del ponente:

* **Nodos temáticos (Slides / Bloques visuales):** Múltiples vistas, diagramas, métricas e imágenes pre-generadas para cada tema o subtema (Tema 1, Tema 2, Tema 3, Tema 4, etc.), desacopladas de un orden secuencial fijo.  
* **Banco de Q\&A e Indexación Semántica (RAG):** Documentación, datos técnicos, objeciones frecuentes y preguntas esperadas indexadas en una base de conocimiento, con tarjetas visuales o evidencia ya pre-renderizada para responder consultas puntuales.

## **Fase B: Orquestación en Tiempo Real (Durante la presentación)**

* **1\. Escucha activa y detección de contexto (ASR \+ Semantic Router):** El sistema transcribe el audio en streaming con baja latencia y clasifica continuamente qué nodo temático o intención está abordando el ponente.  
* **2\. Navegación no lineal:** Si el ponente está explicando el Tema 1 y salta directamente al Tema 4 por una digresión o necesidad de la audiencia, la IA detecta el cambio semántico y transiciona automáticamente hacia los visuales del Tema 4 sin intervención manual.  
* **3\. Ensamblaje visual progresivo ("Live Build"):** En lugar de un corte brusco de diapositiva, los elementos (títulos, imágenes, gráficos, puntos clave) aparecen y se reorganizan progresivamente en pantalla a medida que el discurso los menciona, proyectando una construcción en tiempo real.  
* **4\. Modo Q\&A reactivo con respaldo:** Cuando alguien formula una pregunta (o el ponente empieza a responderla), el sistema identifica la consulta en la base de conocimiento y despliega en pantalla la tarjeta visual, dato o diagrama correspondiente como respaldo inmediato.

# **3\. Arquitectura Técnica Tentativa**

| Capa | Responsabilidad | Enfoque / Stack Sugerido |
| :---- | :---- | :---- |
| **Ingesta de Audio (Streaming ASR)** | Captura dual-stream aislada: **mic\_presenter** (voz del orador para navegación de nodos/steps) y **mic\_qa** opcional (push-to-talk para preguntas); sin diarización en sala | Whisper streaming / Deepgram Nova con VAD local (Silero). Fallback a disparo manual de Q\&A en HUD si no hay mic\_qa |
| **Motor de Enrutamiento Semántico** | Doble carril: carril léxico rápido (\~400–800 ms) para detonadores directos y carril semántico (\~1,2–2,5 s) con estado HOLD/UNKNOWN | Embeddings ligeros \+ SLM/LLM rápido con salida estructurada. Interfaz agnóstica (RouterProvider) lista para API rápida en MVP o inferencia local offline posterior |
| **Grafo de Estado y Base de Conocimiento** | Almacenar nodos temáticos, assets visuales y fragmentos de Q\&A | Grafo de estados en memoria \+ búsqueda vectorial (pgvector / Qdrant local) |
| **Motor de Renderizado Dinámico** | Transiciones fluidas, layout adaptativo y efecto de construcción en vivo | Web app (React \+ Framer Motion / View Transitions API / Canvas) controlada por WebSockets |
| **Generación Previa / On-Demand** | Pre-renderizar imágenes, gráficos y cards antes de la sesión (y fallback en vivo) | Pipeline asíncrono previo \+ caché local de imágenes y componentes UI |

# **4\. Ventajas Diferenciales**

* **Amplificación y exponenciación del ponente avanzado:** No busca reducir la carga previa ni crear presentaciones desechables en un solo clic, sino potenciar a presentadores meticulosos que iteran, refinan y afinan continuamente su narrativa (apoyándose activamente en LLMs como Claude para estructurar argumentos y respaldos). La herramienta les otorga un entorno expresivo superior (grafo espacial 2.5D, evidencia reactiva y libertad no lineal) para multiplicar su impacto y autoridad en vivo.  
* **Adaptabilidad real en pitches y defensas:** Ideal para pitches de startups, defensas de tesis o demos técnicas donde el jurado o cliente interrumpe y altera el orden previsto.  
* **Latencia controlada:** Al pre-generar imágenes, diagramas y respuestas antes de la charla y usar la IA en vivo principalmente como *router* y *compositor*, se evita esperar segundos por generación de imágenes en pleno escenario.

# **5\. Preguntas Abiertas y Riesgos Técnicos a Validar**

* **1\. Falsos positivos en transiciones (Jitter visual):** ¿Cómo evitar que una mención de pasada al "Tema 4" mientras se explica el "Tema 1" dispare un cambio prematuro de pantalla? (Requiere histéresis semántica, ventana deslizante de contexto y umbral de confianza o confirmación sutil).  
* **2\. Control manual de emergencia (Override humano):** Definir cómo el ponente puede fijar ("pinear") una lámina o anular una transición automática con un gesto mínimo o atajo si la IA malinterpreta el contexto.  
* **3\. Granularidad del canvas:** Definir si el sistema transiciona entre *slides completas* con animaciones de entrada progresiva o sobre un *lienzo infinito* (tipo spatial canvas) donde cada tema es una región.  
* **4\. Alcance y Prioridad del MVP (Transición Automática por Contexto):** El foco esencial inicial no radica en micro-animaciones o efectos visuales complejos, sino en lograr con precisión quirúrgica que el sistema escuche el hilo argumental y transicione/avance automáticamente entre las láminas y nodos pre-compilados según la hipótesis y estructura de la exposición. Probar primero con un caso de uso acotado (ej. pitch de 5 minutos o defensa con 4 bloques temáticos y 10 preguntas pre-indexadas).  
* **5\. Dependencia de diapositivas como guía/teleprompter (Desorientación del ponente):** Los ponentes que usan las láminas como ancla cognitiva pueden desorientarse si el canvas se mueve con total libertad. Se requiere diseñar dos modos de operación en el sistema: **Modo Co-Piloto Libre (No Lineal)** para navegación fluida guiada por la voz, y **Modo Carril Guiado / Ancla Estructural** con una vista de presentador (HUD) que proyecte el mapa del grafo, el siguiente nodo sugerido y notas clave, permitiendo activar tarjetas Q\&A reactivas ante interrupciones sin desviar su hilo estructural.  
* **6\. Ambigüedad Semántica y Desalineación Fuera de Dominio (Ej. "Chad"):** Riesgo de que términos polisémicos o jerga sean interpretados con el sesgo abierto de Internet en lugar del dominio de la charla (ej. en una ponencia de geopolítica, resolver "Chad" como el meme de internet en vez del país africano). Se mitiga condicionando estrictamente el ASR, la búsqueda vectorial y el router al contexto temático global y a un glosario de términos del proyecto.  
* **7\. Riesgo de Pérdida de Control por Generación Espontánea (Regla de Inventario Cerrado):** El ponente no puede arriesgarse a que la IA genere en vivo láminas, conceptos o diagramas imprevistos. Para garantizar seguridad escénica absoluta, se adopta la política de **Zero Unseen Flows**: el sistema solo puede transicionar o recomponer activos dentro de una lista blanca (*whitelist*) previamente inspeccionada y aprobada por el expositor.  
* **8\. Negaciones, Ironía y Contrafactuales (Fallo de Similitud Coseno Pura):** Los modelos de embeddings calculan alta cercanía semántica entre una frase y su negación (ej. al decir *"hoy no vamos a entrar en métricas de costos"* o *"a diferencia de la arquitectura anterior..."*, el vector arroja un score altísimo contra el nodo de métricas o de arquitectura antigua). Si no se detecta la polaridad negativa o tiempo verbal, se dispara un salto contraproducente. Mitigación: ante un candidato detectado, se ejecuta un clasificador ligero de polaridad o verificación en el SLM rápido que descarte menciones negadas o contrafactuales antes de validar la transición.  
* **9\. Code-Switching y Términos Técnicos en Inglés:** En ponencias de ingeniería o startups en español se mezclan continuamente términos en inglés (ej. *"pipeline", "cold-start", "framework", "fallback"*). Un ASR restringido a un solo idioma alucina o corrompe las transcripciones. Se requiere soporte bilingüe/multilingüe nativo con sesgo explícito en el modelo de audio.

# **6\. Estado del Arte, Referentes y Decisión Arquitectónica (Investigación)**

## **Referentes y Productos Similares**

* **1\. Generadores de decks previos (Gamma, Tome, Beautiful.ai, Manus Slides):** Resuelven la autoría previa a partir de texto o documentos, pero producen presentaciones estáticas o lineales.  
* **2\. Herramientas interactivas con audiencia (Mentimeter, Slido):** Usan IA para agrupar respuestas de encuestas/Q\&A en vivo, pero no orquestan la narrativa visual del ponente por voz.  
* **3\. Prototipos de voz a slide (ej. PrezPal, demos de Generative UI):** Generan láminas completas on-the-fly desde comandos de voz explícitos, sufriendo alta latencia de inferencia/renderizado y falta de control estético.  
* **4\. Diferenciador de esta propuesta:** En lugar de *generar* activos visuales desde cero en vivo (lento, costoso e impredecible), se **pre-compila un grafo de escenas/nodos y tarjetas de Q\&A** antes de la sesión y se ejecuta un **orquestador semántico en tiempo real** que navega, revela y compone los elementos según la voz del ponente.

## **Evaluación de Stack Visual: Three.js / React Three Fiber vs. 2D React \+ Motion**

Tu enfoque previo con **React Three Fiber (R3F)** y **Three.js** (como en *mus3o* o *tiend3o*) encaja directamente si el formato busca impacto espacial:

* **Opción A — Escenario Espacial 3D (Three.js \+ React Three Fiber \+ camera-controls):** Cada tema o bloque de Q\&A es una estación/nodo en un espacio 3D (o una escena con objetos, pantallas flotantes y gráficos 3D). Cuando el orquestador cambia de tema (ej. Tema 1 \-\> Tema 4), la cámara interpola suavemente (*lerp* / *slerp*) hacia el nodo destino y revela progresivamente los meshes o paneles HTML embebidos (\<Html\> de @react-three/drei). Ideal para pitches, demos de producto y defensas memorables.  
* **Opción B — Lienzo 2D / Híbrido (React \+ Framer Motion / View Transitions \+ Reveal.js / tldraw):** Más rápido de pre-compilar para texto denso, tablas y código, usando transiciones FLIP (layout animations) para que las tarjetas parezcan armarse en vivo.  
* **Enfoque recomendado (Híbrido R3F \+ UI React):** Usar R3F para la navegación espacial entre nodos temáticos y transiciones de cámara, combinando paneles UI nítidos (React/Tailwind) para métricas, código y tarjetas de Q\&A.

## **Arquitectura del Orquestador Dinámico (Pre-cómputo \+ Routing en Vivo)**

Para evitar generar contenido en caliente salvo excepciones mínimas, el sistema se divide en dos tiempos:

* **1\. Tiempo de Compilación (Offline / Pre-charla):**  
  * Ingesta del guion, documentación y posibles preguntas del jurado/audiencia.  
  * Un pipeline genera un **Manifiesto de Escena (JSON)** con: lista de nodos (topic\_id, título, resumen semántico, coordenadas 3D o layout, sub-elementos revelables paso a paso) y un índice de **Tarjetas Q\&A** (question\_patterns, answer\_summary, visual\_asset\_url).  
  * Cada nodo y tarjeta Q\&A se embede vectorialmente antes de iniciar la presentación.  
* **2\. Tiempo de Ejecución (Online / En Vivo — Separación de Carriles de Latencia y Habla):**  
  * **Arquitectura de Audio Dual-Stream (mic\_presenter \+ mic\_qa opcional):** La captura se restringe al micrófono cercano del ponente (*mic\_presenter*), dedicado en exclusiva a transicionar nodos temáticos y avanzar *steps\[\]* ignorando preguntas retóricas. Para la audiencia se admite como máximo un segundo micrófono dedicado (*mic\_qa*, de mano o *push-to-talk*) enrutado directamente al *qa\_bank\[\]*. Si no existe *mic\_qa*, el Q\&A opera únicamente por disparo manual en el HUD/smartphone, eliminando por completo problemas de diarización y ruido ambiental.  
  * **Streaming ASR con Sesgo de Dominio (Keyphrase Prompting / Vocabulary Boosting):** Transcripción incremental de baja latencia inyectando el glosario especializado y entidades clave de la charla para asegurar transcripciones correctas de términos contextuales (ej. desambiguar "Chad" hacia la entidad geográfica en lugar del término coloquial).  
  * **Router Desacoplado en Dos Carriles (Aritmética del Habla Real):** Asumiendo que 2–3 frases toman entre 8 y 14 segundos de habla, se descarta el coseno puro con umbrales fijos y se dividen los tiempos de reacción en dos carriles:  
  * **Carril Léxico Rápido (\~400–800 ms):** Opera sobre transcripciones parciales buscando coincidencias exactas o disparadores directos (*voice\_triggers*, anclajes explícitos de *steps\[\]*). Permite saltos casi instantáneos cuando el orador verbaliza una frase clave intencional.  
    * **Carril Semántico Contextual (\~1,2–2,5 s):** Clasificación semántica contextual o re-ranking mediante *cross-encoder* / SLM sobre la última unidad de pensamiento completa. Si la confianza es dudosa, el clasificador entra en estado explícito de abstención **HOLD** o **UNKNOWN**, evitando transiciones espurias.  
    * **Política de Confirmación (Accept-to-Advance):** La decisión del router pre-carga el candidato en el HUD privado. Salvo en modo carril guiado con cuenta atrás visible (\~400 ms), el avance efectivo se valida con confirmación explícita (clic o toque de control).  
  * **Regla Estricta de Inventario Cerrado (Zero Unseen Flows / Sin Generación Inédita):** Queda terminantemente prohibido generar en vivo pantallas, flujos o diagramas que el ponente no haya visto y validado de antemano. En vivo la IA únicamente orquesta, activa o recompone bloques existentes de la lista blanca (*whitelist*). Ante consultas fuera de base, el sistema sugiere en el HUD una respuesta o recurre a una tarjeta genérica de respaldo pre-aprobada, preservando el control total del orador.

# **7\. Modelo Visual 2D-First / 2.5D y Coreografía de Enmascaramiento de Latencia**

## **Arquitectura Visual 2.5D (Canvas Espacial \+ Profundidad Z \+ Micro-3D)**

Para garantizar 60 FPS estables en cualquier portátil sin sobrecalentamiento ni retrasos por escalado HDMI en proyectores de sala, la interfaz adopta una arquitectura **2D-First Rápida** (React \+ Framer Motion con transiciones ágiles de 150–250 ms y soporte nativo para *prefers-reduced-motion*), reservando las vistas espaciales 3D/R3F como capa estética opcional:

* **1\. Capa Base (Fondo Vivo y Red de Nodos en R3F / WebGL):** Una malla de partículas sutiles o grafo topológico en profundidad Z que conecta visualmente los temas (Tema 1, Tema 2, Tema 4, Nodos de Q\&A). Cuando la cámara se desplaza entre temas, el fondo aplica **parallax multinivel** y resalta las aristas activas.  
* **2\. Capa Media (Tarjetas y Contenedores Flotantes en Espacio 2.5D):** Las láminas y bloques de contenido se posicionan en planos X/Y con ligeras variaciones de profundidad Z y rotación sutil (*tilt* / perspectiva CSS 3D o planos R3F con \<Html\>), proyectando sombras dinámicas y desenfoque de profundidad (*depth-of-field* / *backdrop-blur*) sobre los nodos inactivos.  
* **3\. Capa Frontal (Micro-elementos 3D Puntuales):** Pequeños acentos tridimensionales (ej. un modelo ligero GLTF, gráfico de barras 3D extruido o ícono rotando suavemente) integrados dentro de tarjetas clave para dar dinamismo sin comprometer los 60 FPS ni la legibilidad del texto.

## **Estrategia de Enmascaramiento de Latencia (Perceived Latency \< 100 ms)**

Dado que el ciclo completo **VAD \-\> ASR Streaming \-\> Router Semántico** tarda entre **500 ms y 700 ms**, la interfaz nunca debe quedarse congelada esperando la decisión del modelo. Se implementa una **máquina de estados de animación en 3 fases** que convierte ese tiempo de cómputo en feedback visual orgánico:

| Ventana Temporal | Estado del Orquestador | Coreografía Visual en Pantalla |
| :---- | :---- | :---- |
| **0 – 150 ms** (Inicio de frase) | LISTENING (VAD activo) | Micro-pulso reactivo al volumen de voz en el borde del nodo actual o en la red de fondo; sin alterar el texto aún. |
| **150 – 500 ms** (Transcripción parcial \+ Embedding) | ANTICIPATING (Pre-intent detectado) | **Feedback privado en HUD (Zero Flickeo Público):** La Pantalla Pública permanece serena; el estado de anticipación (aristas iluminadas y nodo candidato) se proyecta exclusivamente en el HUD del ponente para no generar nerviosismo ni parpadeos ante la audiencia. |
| **500 – 700 ms** (Confirmación del Router \+ Histéresis) | TRANSITIONING (GOTO\_NODE / REVEAL\_STEP) | **Vuelo de cámara y ensamblaje progresivo:** Interpolación con curvas *spring* (stiffness: 120, damping: 20\) hacia el nuevo nodo confirmado; los bloques internos entran en cascada (*stagger* de 60–90 ms por elemento) con efecto de construcción en vivo. |

## **Reglas de Fluidez y Rendimiento**

* **Transiciones cancelables (Interruptible Springs):** Si a los 400 ms el ponente cambia de rumbo antes de completar el salto, las físicas *spring* (Framer Motion / maath damp3 en R3F) redirigen la trayectoria sin cortes ni saltos bruscos.  
* **Pre-carga de texturas y DOM:** Todos los nodos del manifiesto se montan en un pool virtual o con visibility / LOD (*Level of Detail*) antes de iniciar la presentación para evitar *frame drops* al enfocar un nodo lejano.

# **8\. Blueprint Técnico del MVP: Contratos de Datos, Protocolo WebSocket y Hoja de Ruta**

## **8.1. Esquema del Manifiesto de Escena (JSON Pre-compilado)**

Antes de iniciar la presentación, el compilador offline genera un archivo *manifest.json* que define la topología espacial 2.5D, los bloques revelables por nodo y el banco de Q\&A indexado vectorialmente:

* **meta:** presentation\_id, title, speaker, created\_at, embedding\_model, **domain\_context** (descripción semántica de alto nivel del tema global de la charla para anclaje contextual), **glossary\_bias\[\]** (términos clave bilingües en español/inglés, acrónimos y entidades protegidas para desambiguación y code-switching en el ASR/Router, ej. "Chad: República del Chad", "cold-start", "embedding") y **voice\_triggers\[\]** (detonadores verbales deterministas globales, ej. "volver atrás" \-\> UNDO\_LAST\_TRANSITION, "siguiente punto" \-\> NEXT\_STEP).  
* **nodes\[\] (Nodos Temáticos):**  
  * topic\_id: Identificador único (ej. "node\_intro", "node\_arch", "node\_metrics").  
  * title: Título visible en el grafo y encabezado de tarjeta.  
  * semantic\_anchors\[\]: Frases clave y resumen conceptual usados para calcular similitud coseno en vivo.  
  * spatial: Coordenadas { x, y, z, tilt\_deg } en el espacio 2.5D y lista de connected\_to\[\] para renderizar las aristas del grafo en WebGL/R3F.  
  * steps\[\]: Secuencia de sub-elementos revelables (step\_id, trigger\_keywords\[\], trigger\_phrases\[\], component\_type — heading, metric\_card, code\_block, micro\_3d\_chart, image — y payload).  
  * trigger\_phrases\[\] (Detonadores Verbales Locales): Expresiones directas en lenguaje natural que fuerzan un salto inmediato e infalible a este nodo o sub-elemento (ej. "veamos los números", "pasemos a la arquitectura").  
* **qa\_bank\[\] (Tarjetas Reactivas de Q\&A):**  
  * qa\_id: Identificador de pregunta frecuente.  
  * question\_patterns\[\]: Variantes semánticas de la pregunta esperada.  
  * card\_payload: Título corto, dato clave, gráfico o diagrama pre-renderizado y fuente de respaldo.

## **8.2. Protocolo de Eventos en Tiempo Real (WebSocket / State Bus)**

El backend orquestador y el cliente visual (React \+ R3F \+ Framer Motion) se comunican mediante mensajes JSON ligeros para desacoplar la inferencia de la animación a 60 FPS:

* **1\. AUDIO\_VAD\_STATE (0–150 ms):** { type: "LISTENING", rms\_level: 0.42 } — Dispara el micro-pulso reactivo a la voz en el nodo activo.  
* **2\. INTENT\_CANDIDATE (150–500 ms):** { type: "ANTICIPATING", candidate\_node\_id: "node\_metrics", confidence: 0.78 } — Ilumina la arista correspondiente en el grafo 2.5D e inicia el *zoom-out* preventivo (scale: 0.96).  
* **3\. STATE\_TRANSITION (500–700 ms):** { type: "GOTO\_NODE" \| "REVEAL\_STEP" \| "SHOW\_QA\_CARD", target\_id: "node\_metrics", step\_index: 0, transition\_ms: 450 } — Ejecuta el vuelo de cámara con curva *spring* y el ensamblaje en cascada (*stagger*).  
* **4\. MANUAL\_OVERRIDE y Desatador UNDO (Control Total del Ponente):** { type: "PIN\_NODE" \| "FORCE\_GOTO" \| "DISMISS\_QA" \| "UNDO\_LAST\_TRANSITION", target\_id?: string } — Permite fijar una lámina, forzar un salto, descartar tarjetas o disparar **UNDO\_LAST\_TRANSITION** (mediante tecla *Z*, botón en HUD o comando de voz "volver atrás"). Esta acción devuelve la cámara de inmediato al nodo previo y activa un **suppression cooldown de 8–10 segundos** sobre el nodo descartado para evitar que el router reincida por inercia de la ventana acústica.  
* **5\. Trace Log y Reconstrucción Post-Sesión:** El backend registra la secuencia temporal de eventos STATE\_TRANSITION ejecutados en vivo. Al finalizar la charla, se genera un export lineal (PDF/deck) que consolida únicamente los nodos, bloques y tarjetas Q\&A efectivamente desplegados, descartando ramas no utilizadas del grafo.

## **8.3. Reglas de Histéresis y Control de Estabilidad del Router**

Para evitar saltos erráticos (*jitter* visual), interpretar negaciones y priorizar el ritmo del orador:

* **Ventana deslizante:** Se evalúan las últimas 2 a 3 frases transcritas ponderando más la frase más reciente (w \= \[0.2, 0.3, 0.5\]).  
* **Abstención y Clasificación Contextual (Reemplazo de Umbrales Fijos):** En lugar de umbrales rígidos de coseno (delta \> 0.12 o 0.74), el enrutamiento semántico emplea un clasificador con salida ternaria (ADVANCE\_NODE, REVEAL\_STEP, HOLD/UNKNOWN). Si la intención no es concluyente o detecta divagación, emite HOLD manteniendo el estado visual intacto.  
* **Cooldown post-transición y lista negra temporal de UNDO:** Ventana de enfriamiento de 1,200 ms tras completar un salto estándar. Si se ejecuta un **UNDO\_LAST\_TRANSITION**, el nodo revertido ingresa a una lista negra temporal (bloqueo estricto de 8–10 segundos), ignorando cualquier embedding entrante hacia ese nodo mientras el ponente aclara su idea.  
* **Filtro de Polaridad y Negación:** Detección de patrones gramaticales de negación o descarte (ej. "no vamos a ver...", "lejos de...", "a diferencia de...") antes de emitir GOTO\_NODE, suprimiendo falsos positivos por alta similitud vectorial.  
* **Jerarquía de Prioridad Local vs. Global (REVEAL\_STEP vs GOTO\_NODE):** Si el nodo activo tiene steps\[\] pendientes de ser revelados, el router favorece el avance interno reduciendo el umbral de activación de REVEAL\_STEP (umbral \~0.62) e incrementando la exigencia para saltar a un nuevo nodo global (umbral \> 0.78), protegiendo la conclusión natural del tema en curso.

## **8.4. Hoja de Ruta de Implementación (MVP en 3 Fases)**

* **1\. Fase 1 — Núcleo de Transición Automática por Contexto (MVP Prioritario):** Centrarse en la mecánica crítica: avance y navegación autónoma de láminas/nodos pre-compilados en función de la hipótesis y el discurso del orador, validando la sincronía semántica antes de añadir capas de animación compleja.  
* **2\. Fase 2 — Pipeline de Audio y Router con Histéresis:** Integrar captura de micrófono con Silero VAD, transcripción incremental (Deepgram Nova o Whisper streaming local) y cálculo de similitud coseno en memoria sobre embeddings pre-calculados, conectando los eventos LISTENING, ANTICIPATING y TRANSITIONING al frontend.  
* **3\. Fase 3 — Compilador Automático desde Documentos:** Crear el script offline que ingesta un guion o documento Markdown/PDF, extrae nodos temáticos, genera el manifest.json, pre-renderiza activos visuales y calcula todos los vectores antes de presentar.

# **9\. Análisis de Mercado, Barreras de Adopción y Valor Real**

## **9.1. Tamaño y Dinámica del Mercado (Corte 2026\)**

* **Expansión del sector:** El mercado global de herramientas de generación de presentaciones con IA se sitúa alrededor de los \$2,000 millones USD en 2025–2026, con proyecciones de crecimiento anual compuesto (CAGR) superiores al 18% hacia la próxima década.  
* **Commoditización de la generación estática:** Plataformas líderes como Gamma (70M+ usuarios y valuación de \$2.1B en 2026), Pitch, Beautiful.ai y Manus Slides han convergido en tiempos de generación de 22 a 42 segundos para un deck completo. Generar slides estáticas dejó de ser un diferenciador técnico.  
* **Casos de fracaso y pivote relevantes:** Tome —que levantó \$81M USD como pionero de presentaciones con IA— cerró su producto de slides en abril de 2025 para pivotar hacia un CRM con IA (*Lightfield*), evidenciando que vender únicamente generación de diapositivas estáticas carece de retención suficiente frente a incumbents como Canva, PowerPoint Copilot y Google Slides.  
* **Nicho adyacente en nacimiento:** Plataformas como *Seminara* exploran avatares/agentes autónomos que exponen slides 24/7 sin intervención humana, pero **no existe un estándar consolidado de copiloto visual en vivo para ponentes humanos** que orqueste un grafo no lineal mediante voz en tiempo real.

## **9.2. Barreras Históricas y Riesgo Estratégico (Clonación por Incumbents)**

* **1\. Obsesión de la industria con el "Time-to-First-Draft":** Casi toda la inversión de 2023–2026 se concentró en ahorrar tiempo *antes* de la reunión (pasar de un prompt a 10 láminas), ignorando el momento de mayor tensión y valor: la **ejecución en vivo** frente a clientes, jurados o audiencias.  
* **2\. Latencia y costo de la generación on-the-fly:** Los primeros intentos de "voz a slide" intentaban redactar texto y generar imágenes en tiempo real durante la charla, provocando esperas de 3–10 segundos por lámina y alucinaciones visuales inaceptables en vivo. (Nuestra arquitectura resuelve esto separando **pre-cómputo offline** de **routing semántico sub-segundo**).  
* **3\. Problema de control y confianza del ponente (Falso disparo / Jitter):** En una presentación real, perder el control de lo que se proyecta detrás de ti genera ansiedad escénica. Sin histéresis semántica ni mecanismos claros de *override* / *pinning*, una mención de pasada dispara cambios erráticos de pantalla.  
* **4\. Fricción con formatos corporativos heredados (.pptx) y solución por Trace Export:** Las empresas exigen un entregable estático posterior. En lugar de forzar un export del grafo completo con ramas no visitadas, el sistema implementa **Reconstrucción Post-Sesión (Playback / Trace Export)**: a partir del log cronológico de eventos *STATE\_TRANSITION* ejecutados en vivo, reconstruye y exporta una secuencia lineal limpia con las láminas, visuales y tarjetas Q\&A que efectivamente se mostraron durante la reunión.  
* **5\. Enfoque frente a incumbentes y protección de créditos (Atribución Técnica):** Más que competir frontalmente o preocuparse por si gigantes como Gamma o Microsoft asimilan el concepto, la meta central es resolver una necesidad genuina propia y crear una herramienta de adopción real. Para blindar la autoría, se prioriza documentar y publicar abiertamente la arquitectura técnica, benchmarks de latencia y demos públicas interactivas (open-source / whitepaper técnico), garantizando créditos verificables de innovación e impacto en la comunidad.

## **9.3. ¿Qué aportaría realmente? (Herramienta de Exponenciación y Modos de Operación)**

* **Herramienta para presentadores iterativos (Power Users):** El target no es el creador esporádico que busca "hacer una slide rápida y olvidarse", sino ponentes que dedican horas a pulir el ritmo, la jerarquía visual y las respuestas a objeciones, usando con frecuencia LLMs (como Claude) como compañeros de sparring intelectual. Les ofrece un entorno no lineal y reactivo que traduce ese trabajo meticuloso en una ejecución escénica sin precedentes.  
* **1\. Desacopla el pensamiento del ponente de la rigidez lineal:** Permite conversar, saltar del Tema 1 al Tema 4 según el interés del interlocutor y volver atrás sin romper el flujo ni buscar láminas manualmente ("déjame buscar esa slide").  
* **2\. Respaldo visual instantáneo en objeciones y Q\&A (Ventas B2B, Pitches y Defensas):** Cuando un cliente o jurado lanza una pregunta difícil sobre arquitectura, precios o métricas, el sistema detecta la intención y despliega automáticamente la tarjeta o diagrama de respaldo desde la base de conocimiento pre-indexada, elevando la autoridad y velocidad de respuesta.  
* **3\. Efecto narrativo "Live Build" con alta retención de atención:** Al ensamblar bloques, métricas y conexiones 2.5D progresivamente al ritmo de la voz (en lugar de mostrar paredes de texto estáticas desde el segundo cero), mantiene el foco cognitivo de la audiencia alineado exactamente con lo que se está diciendo.  
* **4\. Segmento Objetivo, Disposición a Pagar y Tesis de Salida (M\&A):**  
  * *Founders levantando capital (Demo Days / VCs):* Donde el pitch dura 3–5 minutos y el Q\&A define la inversión.  
  * *Ingenieros de Preventa (Solutions Engineers) y Ventas B2B complejas:* Que adaptan cada demo técnica en vivo según las objeciones del cliente.  
* *Defensas académicas, ponencias técnicas y educación:* Donde las preguntas requieren navegar evidencia documental al instante.  
  * *Power users y suscriptores avanzados de Gamma y Canva:* Usuarios que ya superaron el encanto de la generación estática de una pasada y exigen control, personalización y sofisticación en vivo.  
  * **Criterio de Éxito Real (Evitar el "Shelfware"):** El éxito primordial del proyecto no se mide en métricas de startup masiva ni en proyecciones de M\&A, sino en que **nosotros mismos y ponentes cercanos lo adoptemos con entusiasmo** en charlas reales, hackatones, defensas o demos técnicas porque ofrece una ventaja palpable que ninguna otra herramienta brinda.  
* **5\. Adaptabilidad a perfiles mediante dos Modos de Operación:**  
  * **Modo Co-Piloto Libre (No Lineal):** Diseñado para oradores experimentados, founders y technical presales que improvisan y saltan naturalmente entre conceptos; la IA rastrea la voz y compone el escenario en vivo sin ataduras.  
  * **Modo Carril Guiado / Ancla Estructural (Semi-Lineal con HUD de Ponente):** Para usuarios que dependen de la presentación como teleprompter o mapa de ruta para no perder el hilo; provee una vista de presentador con el árbol temático, nodo sugerido siguiente y notas de apoyo, integrando tarjetas Q\&A reactivas ante preguntas sin romper la secuencia base.

# **10\. Diseño Conceptual del Producto (Antes de Construir)**

Antes de escribir la primera línea de código en el backend o pipeline de audio, es fundamental cerrar las decisiones clave de experiencia de usuario y flujo operativo:

* **1\. El momento de preparación (Zero-Friction Input y Aprobación de Inventario Cerrado):** Pasar de un guion estructurado en Markdown, un chat de Claude o un PDF existente a un grafo listo en \< 2 minutos. El pipeline offline extrae los anclajes semánticos, define el *domain\_context* y el glosario de desambiguación, y consolida una lista blanca estricta (*whitelist*) de nodos y tarjetas. El ponente revisa y valida el 100% del inventario visual, garantizando la regla de **Zero Unseen Flows** en vivo.  
* **2\. La experiencia en vivo (Pantalla Pública vs. Vista de Ponente / HUD):** Diseñar con claridad meridiana ambas perspectivas:  
  * **Pantalla Pública (Audiencia / Proyector):** Canvas 2.5D minimalista, elegante y limpio; animaciones de ensamblaje progresivo (*live build*), transiciones fluidas de cámara y despliegue instantáneo de tarjetas de respaldo en Q\&A sin rastro de teleprompter ni controles técnicos.  
  * **Vista de Ponente (HUD en laptop / teléfono móvil):** Mapa interactivo de nodos, transcripción en streaming bilingüe con frases activas resaltadas, pre-visualización privada de candidatos (ANTICIPATING), indicador de pasos pendientes (steps\[\]), botón destacado de **UNDO / Deshacer**, botones de PIN y forzado. Contempla versión web responsiva para operar desde el smartphone vía WebSocket LAN cuando la pantalla principal del equipo esté ocupada duplicando la presentación en el proyector.  
* **3\. Regla de confianza (Human-in-the-loop vs. Full Auto):** Establecer la política de activación predeterminada para asegurar que el sistema potencie al ponente y nunca sabotee una presentación real. Se define un modelo escalonado donde la sugerencia y pre-carga son transparentes, pero el cambio de nodo puede requerir un umbral de confianza sumamente estricto o un gesto de confirmación sutil (ej. pausa deliberada o toque táctil en el HUD) cuando la certeza semántica sea moderada.  
* **4\. Prueba conceptual en papel / "Mago de Oz":** Validar la dinámica humana antes de implementar la infraestructura de ASR y WebSockets. Se simulará una charla corta (3 a 5 minutos) con un observador operando las transiciones del canvas manualmente desde el teclado a medida que el ponente expone e interactúa con preguntas, midiendo la sensación de naturalidad, el ritmo y el grado de confianza en el escenario.  
* **5\. Anclaje de Dominio y Filtro Anti-Polisemia:** Definir la estrategia conceptual para que el sistema opere siempre condicionado por el ámbito de la presentación. La desambiguación semántica (ej. "Chad" como país vs. meme popular) se resuelve anclando las interpretaciones al espacio temático de la charla definido en la pre-compilación, descartando cualquier asociación fuera del universo de discurso previsto.

# **11\. Plan de Construcción en 1 Tarde (MVP Realista \+ División de Roles con Jean)**

## **11.1. Regla de Alcance: Qué SÍ entra en 1 tarde y qué NO entra**

Para lograr un MVP funcional, vistoso y sin frustraciones en \~4–5 horas de trabajo conjunto, se recorta todo lo que no aporte valor inmediato al demo en vivo, apoyándose activamente en agentes de desarrollo con IA (Claude Code / OpenCode / agy) bajo supervisión arquitectónica humana para maximizar velocidad, diversión y rigor técnico:

* **LO QUE SÍ ENTRA (El Núcleo Mágico 2D-First):**  
  * **1\. Lienzo 2D-First con 4 nodos temáticos \+ 3 tarjetas Q\&A:** Montado en React con animaciones de layout ultraligeras (150–250 ms), soporte para *prefers-reduced-motion* y cero sobrecarga de GPU/CPU en portátiles de sala.  
  * **2\. Transiciones fluidas con enmascaramiento de latencia:** Estados visuales claros (LISTENING, ANTICIPATING, TRANSITIONING) con animaciones *spring* interrumpibles (Framer Motion / R3F) y revelado progresivo de bloques (steps\[\]).  
  * **3\. Pipeline de Audio Dual-Stream y Doble Carril de Inferencia:** Ingesta de *mic\_presenter* con fallback a disparo manual de Q\&A si no hay *mic\_qa*. Carril léxico rápido (\~400–800 ms) para comandos clave y carril semántico (\~1,2–2,5 s) con estado **UNKNOWN/HOLD**.  
  * **4\. Política "Accept-to-Advance" en HUD:** Pre-carga privada en el panel del orador para confirmar con clicker/tecla rápida, reservando el avance automático continuo para modo carril guiado con cuenta atrás de \~400 ms.  
* **LO QUE QUEDA FUERA DE ESTA TARDE (Deuda deliberada):**  
  * Compilador automático desde PDF/Markdown (para la tarde se arma 1 manifest.json a mano o asistido con un prompt en 10 minutos).  
  * Exportación a .pptx / PDF post-sesión (solo se guarda el array de eventos en consola/JSON).  
  * Modelos 3D complejos GLTF o shaders pesados (basta con tarjetas 2.5D con profundidad Z, paralaje y conexiones SVG/Canvas).  
  * **Inferencia 100% local con SLMs cuantizados en el MVP inicial:** Dado que ambos cuentan con experiencia operando y desplegando modelos locales (SLMs / embeddings en CPU/GPU), el sistema se diseña desacoplado mediante el contrato *RouterProvider*. La inferencia local offline queda catalogada como fase de optimización posterior (Modo Offline / Privacidad bajo NDA y salas sin conexión), evitando fricciones de despliegue en la tarde del MVP.

## **11.2. División de Trabajo Paralela (Sin pisarse el código)**

Diseñado para que ambos puedan aportar criterio de diseño y arquitectura trabajando en paralelo sobre el mismo manifest.json acordado en los primeros 20 minutos, orquestando agentes de código para acelerar la implementación de cada carril:

* **Carril A — Frontend Espacial 2.5D, Coreografía y HUD (Jesús):**  
  * Montaje del grafo espacial 2.5D, transiciones de cámara/tarjetas con físicas *spring*, animaciones de anticipación (ANTICIPATING), ensamblaje en cascada (*live build*) y vista de control HUD (PIN, override manual y simulación por teclado 1..4 / Q desde el minuto 30).  
* **Carril B — Pipeline de Voz, Router Semántico e Inventario Cerrado (Jean):**  
  * Ingesta de audio dual-stream (aislamiento estricto de mic\_presenter y soporte para mic\_qa push-to-talk opcional), implementación del doble carril (léxico rápido \~400–800 ms \+ semántico contextual con estado HOLD/UNKNOWN) vía RouterProvider, eliminación de umbrales rígidos de coseno y validación estricta de whitelist (Zero Unseen Flows).  
* **Punto de encuentro (Contrato compartido):** Ambos consumen y emiten exactamente los 4 eventos JSON definidos en la Sección 8.2 (LISTENING, ANTICIPATING, GOTO\_NODE / SHOW\_QA\_CARD, MANUAL\_OVERRIDE).

## **11.3. Huecos Técnicos de Última Milla (Parches antes de empezar)**

* **1\. Sincronización entre Pantalla Pública y HUD sin montar servidor complejo:** Usar BroadcastChannel API nativo del navegador para sincronizar en \< 5 ms la ventana del proyector y la ventana/pestaña del HUD en la misma máquina sin latencia de red.  
* **2\. Eco del micrófono / Feedback loop:** Si el sistema reproduce algún sonido o alguien habla cerca de los parlantes, asegurar echoCancellation: true y noiseSuppression: true en navigator.mediaDevices.getUserMedia.  
* **3\. Degradación elegante si falla la red o el ASR:** Mantener siempre activas las teclas numéricas (1..4) y de Q\&A (Q1..Q3) como respaldo invisible en el HUD para que la presentación nunca se quede trabada.  
* **4\. Mapeo de tecla UNDO y detonadores verbales en el MVP:** Asignar la tecla *Z* y *Backspace* en el HUD para disparar UNDO\_LAST\_TRANSITION con bloqueo temporal de 8–10 segundos sobre el nodo cancelado. Incluir en el manifest inicial 3 detonadores verbales directos: *"veamos los números"* (salto al nodo de métricas), *"siguiente punto"* (REVEAL\_STEP inmediato) y *"volver atrás"* (disparo verbal de UNDO).