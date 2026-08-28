# Changelog

## 0.1.1

- Take the startup editor. VS Code opens its own welcome page by default, which counts as an
  open editor, so on a fresh install the dashboard never got the empty window. The first run
  now turns the welcome page off and takes the window it was already in - and says so, with
  an `Undo`. It asks once; the setting is yours after that.

## 0.1.0

First release.

- A start screen listing the projects in your projects folder, with each one's icon,
  description, language, last commit and git state.
- Finds that folder by itself on first run - `~/Code`, `~/Projects`, `~/Developer` and
  the other usual places - and asks only when there is more than one candidate.
- Filter as you type, arrow keys to move, `enter` to open, `cmd`/`ctrl`+`enter` for a new window.
- New project from an empty folder or any template repository, with a fresh git history.
- Reveal in the file manager, and delete to the trash with a confirmation that says what
  is uncommitted or unpushed.
