# 🌿 Chirpy CMS — Editor Local para Jekyll/Chirpy

Un mini CMS local tipo Notion/Medium que genera posts listos para Jekyll Chirpy.

## ✨ Características

- **Editor dividido**: escribe Markdown y ve el preview al mismo tiempo
- **Metadatos visuales**: título, descripción, fecha, categorías, tags — sin YAML manual
- **Subida de imágenes**: drag & drop → se guardan en `assets/img/posts/`
- **Toolbar completa**: prompts (tip/info/warning/danger), bloques de código, tablas, embeds de YouTube/Twitch/Spotify, etc.
- **Front matter automático**: genera el YAML correcto para Chirpy
- **Nombre de archivo automático**: `YYYY-MM-DD-slug-del-titulo.md`
- **Lista de posts**: abre y edita posts existentes
- **Vista del archivo**: copia el contenido completo generado

---

## 🚀 Instalación y uso

### 1. Requisitos
- Node.js 18+ instalado

### 2. Colocar el CMS

Copia la carpeta `chirpy-cms/` donde quieras (puede estar fuera de tu repo Jekyll):

```bash
cd ~/proyectos/          # o donde prefieras
mv chirpy-cms/ .         # ya está aquí
cd chirpy-cms
```

### 3. Instalar dependencias

```bash
npm install
```

### 4. Iniciar el servidor

```bash
npm start
```

Abre tu navegador en: **http://localhost:3737**

### 5. Conectar tu repositorio

Al abrir la app por primera vez, ingresa la **ruta absoluta** a la raíz de tu repo Jekyll/Chirpy:

```
/Users/tu-nombre/mi-blog-chirpy
```

Esta configuración se guarda en `cms-config.json` y persiste entre sesiones.

---

## 📂 Estructura esperada en tu repo

El CMS trabaja con esta estructura estándar de Chirpy:

```
mi-blog-chirpy/
├── _posts/              ← aquí se guardan los posts
├── assets/
│   └── img/
│       └── posts/       ← aquí se guardan las imágenes subidas
└── ...
```

Si `assets/img/posts/` no existe, se crea automáticamente.

---

## ⌨️ Atajos de teclado

| Atajo | Acción |
|-------|--------|
| `Ctrl/Cmd + S` | Guardar post |
| `Tab` | Indentación (2 espacios) en el editor |

---

## 🛠 Cómo funciona por dentro

1. El servidor Express (puerto 3737) sirve la interfaz y expone una API REST
2. Los posts se leen/escriben directamente en `_posts/` de tu repo
3. Las imágenes se guardan en `assets/img/posts/`
4. El front matter YAML se genera automáticamente según el formato de Chirpy
5. El nombre del archivo se genera como `YYYY-MM-DD-titulo-del-post.md`

---

## 🔧 Cambiar el puerto

```bash
PORT=8080 npm start
```

---

## 💡 Tips

- Puedes tener el CMS corriendo mientras Jekyll también corre (`bundle exec jekyll serve`) — son independientes
- Las imágenes que subas aparecen inmediatamente en tu sitio Jekyll local
- Usa la pestaña "Vista del archivo" para copiar el contenido y pegarlo en VS Code si necesitas
- Ctrl+S guarda en cualquier pestaña del editor
