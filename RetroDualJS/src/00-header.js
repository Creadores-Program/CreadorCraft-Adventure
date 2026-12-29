/*!
 * RetroDual2D Engine v1.1.0
 * Motor 2D para CreadorCraft (Web/JavaScript, ECMAScript 3)
 * (c) 2026 Creadores Program
 * https://github.com/Creadores-Program
 *
 * Arquitectura:
 *   00-polyfills.js    - Compatibilidad ES3 (rAF, Date.now, isArray, forEach/map con fallback, Uint8Array de lectura)
 *   01-utils.js        - Matemática de wrap-X, AABB, clamp, strings
 *   02-binary.js       - Lector/Escritor binario Big-Endian alineado al protocolo CreadorCraft 2D
 *   03-config.js       - Constantes del protocolo (opcodes, AssetType, plataformas, clima, click)
 *   03-types.js        - Tipos base: Point, Size, Rect, Color, AssetDef
 *   04-eventemitter.js - EventEmitter minimalista (prototype-based)
 *   05-textures.js     - Gestión de texturas: color primario + caché por proximidad con TTL 60s
 *     06-audio.js      - Audio 3D posicional (PannerNode/StereoPanner/<audio> fallback)
 *   07-world.js        - Mundo 2D: indexado y + (x * maxY), wrap-X, líquidos/void, luz por columna
 *   08-collision.js    - Colisiones RGBA (bounding box de entidades y fila superior alfa>=200 de bloques)
 *   09-physics.js      - Física del jugador local: gravedad, salto estilo Mario, vuelo
 *   10-camera.js       - Cámara 2D con wrap-X continuo (sin cortes)
 *   11-entities.js     - Entidades y jugador (atlas 64x64: normal/caminar/salto/
 *                        salto-caminar, respiración, ítem rotando, auto-animación)
 *   12-input.js        - Input multi-dispositivo: teclado, touch, gamepad
 *   13-renderer.js     - Renderer canvas 2D con triple render wrap-X
 *   14-hud.js          - HUD: vida, rubíes, chat, pausa, hotbar 1 slot + inventario 25 slots
 *   15-interact.js     - Interacción con rango 4 bloques y raycast de oclusión
 *   16-uiframe.js      - UI modulares del protocolo: ModalUI, SimpleUI, CustomUI
 *   17-engine.js       - Núcleo orquestador + API pública
 */
