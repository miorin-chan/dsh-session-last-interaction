# dsh-session-last-interaction

[简体中文](README.zh.md)

Session times in the sidebar count from the last interaction, not your last message.
When a reply finishes, the time and the recent order update.

## Installation

Run `pnpm install --frozen-lockfile` in the source checkout to build it.
In **Plugins** > **Add plugin**, choose this directory or use `install_bundle` for it.
The bundle appears as **Last interaction time**.
Disable it in **Plugins** to bring DSH's own times back.
With Atlas Profile installed, the same switch also appears under **Sessions** on its page in **Settings**.

## What counts as an interaction

- You send a message.
- The model finishes its turn, including a turn you stop or one that fails.

Tool calls and streaming inside a turn do not move the time, so a running session still counts from your message.
The row label, the hover card and the recent order all use the same time.
Manual order and pinned sessions stay where they are.

## Limits

Sessions that finished before you enabled the plugin keep showing the time of your last message
until you open them once.

[Project documentation](docs/README.md)
