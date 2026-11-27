/** Optional board operations occupy ordinary engine undo slots. References to a
 * discarded redo branch (or an expired history array) can be garbage-collected. */
export interface BoardEdit {undo():void; redo():void}
interface HistoryState {cursor:number; edits:(BoardEdit | undefined)[]}
interface HistoryEngine {
  command: {history:string[]; activeHistoryIndex:number; originAddHistory():void};
  opt:{maxHistoryCount:number};
  on(event:string, callback:()=>void):void;
  emit(event:string, index:number, length:number):void;
}

export class BoardHistory {
  private states = new WeakMap<string[], HistoryState>();
  private before?: {entries:string[]; cursor:number};

  constructor(private engine:HistoryEngine) {
    engine.on('beforeAddHistory', () => {
      const {history, activeHistoryIndex} = engine.command;
      this.before = {entries:history, cursor:activeHistoryIndex};
    });
    engine.on('back_forward', () => this.sync());
  }

  private sync() {
    const {history, activeHistoryIndex:cursor} = this.engine.command;
    let state = this.states.get(history);
    // The engine copies the history array to truncate its redo branch whenever
    // it appends a new root snapshot. Mirror that change on our sparse sidecar.
    if (!state && history.length && this.before && history !== this.before.entries) {
      const previous = this.states.get(this.before.entries);
      if (previous) {
        const edits = previous.edits.slice(0, this.before.cursor + 1);
        edits.length = this.before.cursor + 2;
        state = {cursor, edits:edits.slice(-history.length)};
        this.states.set(history, state);
      }
    }
    this.before = undefined;
    if (!state) return;
    while (state.cursor > cursor) state.edits[state.cursor--]?.undo();
    while (state.cursor < cursor) state.edits[++state.cursor]?.redo();
  }

  applied(): BoardEdit[] {
    const {history, activeHistoryIndex} = this.engine.command;
    return this.states.get(history)?.edits.slice(0, activeHistoryIndex + 1)
      .filter((edit):edit is BoardEdit => edit !== undefined) ?? [];
  }

  record(edit:BoardEdit) {
    const {command} = this.engine;
    command.originAddHistory();
    const prior = command.history;
    const end = command.activeHistoryIndex + 1;
    if (!prior.length) return;
    const entries = prior.slice(0, end);
    const edits = this.states.get(prior)?.edits.slice(0, end) ?? [];
    edits.length = end;
    entries.push(prior[end - 1]);
    edits.push(edit);
    if (entries.length > this.engine.opt.maxHistoryCount) { entries.shift(); edits.shift(); }
    const cursor = entries.length - 1;
    command.history = entries;
    command.activeHistoryIndex = cursor;
    this.states.set(entries, {cursor, edits});
    this.engine.emit('back_forward', cursor, entries.length);
  }
}
