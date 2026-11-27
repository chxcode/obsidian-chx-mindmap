# Chx MindMap 1.0.5

- In outline and table views, node actions follow the selected row. Insertions, deletions, undo and redo update the rows immediately. Plain titles stay editable inline. Titles containing formatting or formulas open in the canvas rich-text editor.
- Search stays next to the canvas. Enter and Shift+Enter move between individual matches, and Replace this occurrence changes only the highlighted match.
- Annotations and markers are available at the top of the node inspector. Callouts have their own text and background colors. Narrow panes can expand the inspector and minimap on demand.
- Focus mode offers a visible exit button. Leaving a presentation restores the previous view, zoom and pan. Node menus support keyboard navigation.
- Import a file as a new map or insert its main tree beneath a named node. When an import includes free trees, the dialog explains which choice keeps them. The export menu includes a directly editable .chxmap backup and a vault PNG with a copyable embed link.
- Undoing a new branch takes one step. Repeated undo and redo preserve imported titles containing `<` and `&`, rich text, and formulas.
- Closing a map releases its node-resize listeners. Pressing Esc during a resize restores the previous width.
