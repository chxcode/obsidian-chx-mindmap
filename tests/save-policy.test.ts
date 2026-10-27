import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareEditorSave } from '../src/save-policy';

function editingState() {
  const state = { editing: true, input: '正在输入中文', committed: '旧标题', status: '' };
  const editor = {
    isEditingText: () => state.editing,
    flush: () => { state.committed = state.input; state.editing = false; },
    setStatus: (text: string) => { state.status = text; },
  };
  return { state, editor };
}

test('background save defers without committing or closing an active text editor', () => {
  const { state, editor } = editingState();
  assert.equal(prepareEditorSave(editor, true), false);
  assert.equal(state.editing, true);
  assert.equal(state.input, '正在输入中文');
  assert.equal(state.committed, '旧标题');
  assert.match(state.status, /编辑中/);
  assert.doesNotMatch(state.status, /已保存/);
});

test('manual save commits the current text even while the editor remains open', () => {
  const { state, editor } = editingState();
  assert.equal(prepareEditorSave(editor, false), true);
  assert.equal(state.editing, false);
  assert.equal(state.committed, '正在输入中文');
});

test('a deferred background save becomes eligible after text editing ends', () => {
  const { state, editor } = editingState();
  assert.equal(prepareEditorSave(editor, true), false);
  state.editing = false;
  state.committed = state.input;
  assert.equal(prepareEditorSave(editor, true), true);
  assert.equal(state.committed, '正在输入中文');
});
