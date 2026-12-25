# Changelog

## 1.1.0 (2026-12-24)

A full review of the code. Every suspicion was first written as a failing test. The 19 findings are listed in
[TESTING.md](TESTING.md#robustness-review-2026-12-24).

### Fixed
- Removing a person while they are being added to a project can no longer leave them with access.
- The dashboard counts a task with two assignees once.
- An edit is no longer saved on top of someone else's newer text. Both versions are shown first.
- Sorted lists have a fixed order, so pages do not repeat or skip tasks.
- Notifications disappear when access to their project ends.
- Unusual input is answered with a clear 4xx instead of a server error.

### Changed
- All comments and history entries can be read. Before, only the newest ones were shown.
- Every page fits a phone screen.
- CI also starts the production configuration and checks it.

## 1.0.0 (2026-12-24)

First public version: organizations, projects, Kanban board, task lists, comments, notifications, dashboards and audit log.
