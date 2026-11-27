# Chx MindMap 1.0.4

This release fixes edits that could be lost or applied to another node and makes menus and dialogs easier to dismiss.

- Save the current outline or table input immediately with the save shortcut, including in embedded maps. Oversized maps now keep a recoverable draft beside the source file.
- Apply search and replace literally using the current query. Imports, images, annotations and AI branches retain their original target when the selection changes. Removing a free tree can be undone alongside edits to the main tree.
- Close node menus and dialogs with Escape or by right-clicking the blank area. Edited annotations offer a choice to keep editing or discard changes. Zoom and pan survive view changes, and annotation dragging follows the pointer at different zoom levels.
- Preserve Markdown task states, XMind floating topics and their available positions, and Obsidian note links during supported format conversions.

Tested on macOS with Obsidian 1.15.1 in an isolated vault. All 50 native acceptance groups, 29 browser checks and 99 Node tests passed. The AI checks used a simulated response. The minimum supported desktop version remains 1.14.4.
