# 🌿 Chirpy CMS — Editor Local para Jekyll/Chirpy

Un mini CMS local que levanta Jekyll, edita posts en Markdown y muestra una vista previa en tiempo real — todo desde el navegador.

## ✨ Características

- **Editor Markdown completo** con toolbar: prompts (tip/info/warning/danger), bloques de código, tablas, embeds de YouTube/Twitch/Spotify, imágenes, etc.
- **Vista previa dual en tiempo real**:
  - ⚡ **Live** — renderizado instantáneo con marked.js mientras escribes, sin guardar
  - 🌿 **Jekyll** — iframe con el output real de Jekyll/Chirpy, se actualiza automáticamente al guardar
- **Auto-save**: guarda el archivo 1.5 s después de dejar de escribir → Jekyll regenera solo → el iframe se actualiza sin recargar la página
- **Jekyll integrado**: levanta y detiene `bundle exec jekyll serve` desde la interfaz, con logs en tiempo real
- **SSE (Server-Sent Events)**: el servidor notifica al navegador cuando Jekyll termina de regenerar
- **Proxy mismo origen**: el iframe carga Jekyll a través del propio CMS (`/jekyll/`) para poder inyectar el contenido sin restricciones CORS
- **Metadatos visuales**: título, descripción, fecha, categorías, tags, imagen, TOC, pin, math, mermaid — sin YAML manual
- **Subida de imágenes**: drag & drop → se guardan en `assets/img/posts/`
- **Front matter automático**: genera el YAML correcto para Chirpy
- **Nombre de archivo automático**: `YYYY-MM-DD-slug-del-titulo.md`
- **Lista de posts**: abre y edita posts existentes
- **Undo/Redo completo** (Ctrl+Z / Ctrl+Y) en el editor, incluyendo inserciones de la toolbar
- **Compatible con Windows y Linux/macOS**

---

## 🚀 Instalación y uso

### 1. Requisitos

- Node.js 18+
- Ruby + Bundler con Jekyll instalado en tu repo Chirpy

### 2. Instalar dependencias

```bash
cd chirpy-cms
npm install
```

### 3. Iniciar el CMS

```bash
npm start
```

Abre tu navegador en: **http://localhost:3737**

### 4. Conectar tu repositorio

En **Settings**, ingresa la ruta absoluta a la raíz de tu repo Jekyll/Chirpy:

```
/home/tu-usuario/mi-blog-chirpy
```

La configuración se guarda en `cms-config.json` y persiste entre sesiones.

### 5. Levantar Jekyll

Haz clic en **▶ Iniciar Jekyll** en la barra superior. El CMS ejecuta:

```bash
bundle exec jekyll serve --future
```

Puedes ver los logs en tiempo real desde el botón **Logs**.

---

## 📂 Estructura esperada en tu repo

```
mi-blog-chirpy/
├── _posts/              ← los posts se guardan aquí
├── assets/
│   └── img/
│       └── posts/       ← las imágenes subidas se guardan aquí
└── _site/               ← Jekyll genera aquí (el CMS lo vigila)
```

Si `assets/img/posts/` no existe, se crea automáticamente.

---

## ⌨️ Atajos de teclado

| Atajo | Acción |
|-------|--------|
| `Ctrl/Cmd + S` | Guardar post manualmente |
| `Ctrl + Z` | Deshacer |
| `Ctrl + Y` | Rehacer |
| `Tab` | Indentación (2 espacios) en el editor |

---

## 🛠 Cómo funciona por dentro

1. **Servidor Express** (puerto 3737) sirve la interfaz y expone una API REST
2. **Jekyll** corre en segundo plano (puerto 4000), gestionado por el CMS vía `child_process.spawn`
3. **Auto-save**: el editor espera 1.5 s de inactividad y escribe el archivo en `_posts/`
4. **Chokidar** vigila `_site/` — cuando Jekyll termina de regenerar, dispara un evento SSE
5. **SSE** notifica al navegador, que llama a `injectUpdatedContent()`
6. **Proxy `/jekyll/`**: todas las peticiones al iframe pasan por el CMS (mismo origen), permitiendo acceder a `contentDocument` para inyectar solo el artículo sin recargar la página

---

## 🔧 Cambiar el puerto

```bash
PORT=8080 npm start
```

---

## 💡 Tips

- La pestaña ⚡ **Live** es instantánea — úsala mientras escribes
- La pestaña 🌿 **Jekyll** muestra el resultado real con estilos de Chirpy — se actualiza sola al guardar
- Puedes subir imágenes arrastrándolas al editor; la ruta se inserta automáticamente
- Los posts con fecha futura se incluyen gracias al flag `--future`
