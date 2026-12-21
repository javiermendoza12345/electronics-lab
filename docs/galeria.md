# Galería de la comunidad

La galería (`#/galeria`) no tiene servidor. Hay dos formas de compartir:

- **Colección por enlace** (`#/galeria/ver/…`): uno o varios proyectos comprimidos en el
  fragmento de la URL. La crea cualquiera desde **Compartir mis circuitos** y no pasa por nadie.
- **Circuitos de la comunidad**: un archivo JSON por circuito en
  `frontend/src/modules/gallery/community/`. Viajan con la aplicación, así que también
  funcionan sin conexión.

## Añadir un circuito propuesto

**Proponer para la galería** abre una incidencia de GitHub ya escrita, con el enlace del
circuito (o el archivo adjunto, si es grande). Para aceptarla:

1. Abre el enlace y revisa el circuito, el título y la descripción.
2. Añádelo con el enlace o con el archivo:

   ```sh
   node scripts/add-to-gallery.mjs 'https://…/#/compartir/…' \
     --id mi-circuito --title "Título" --author "Autor" \
     --description "Qué hace y qué probar" --tags radio,analógico
   ```

   Si la propuesta trae un archivo, quita el enlace y añade `< circuito.elab.json` al final.

3. Comprueba la entrada con `pnpm vitest run frontend/src/modules/gallery` y fusiona el cambio.

Las pruebas exigen que cada entrada cumpla el formato, conserve su huella SHA-256 y solo use
piezas que existen.
