# Koma

Koma is a local-first Windows project manager for solo devs juggling multiple repos with coding agents. Tasks live right inside each repo (`.tasks/`), pulled into one fast Rust app with a built-in CLI and MCP server for delegating, tracking, and reviewing agent work.

Point it at several different projects no matter where they sit in your files to manage all of them from a single place – while still keeping the tools to compartmentalize them.

While Koma has an opinionated base layer, anything you add on top of it can be fully customized to your needs, either globally or per project.

If you’ve been using something like a TODO.md and want to upgrade while remaining local-first or found tools like Linear too complex for your needs (or too expensive), Koma will likely feel right at home.

## Features

### Kanban

Everything is managed through kanban views so you can quickly and easily drag and drop tasks between groups to update their status.

### Projects &amp; Areas

Koma lets you manage all your tasks from the same app, while allowing you to quickly switch between them through. Got an idea for project B while working on project A ? Just click it in the sidebar and record the new task.

But while this is useful, a project usually ends up with specific building blocks that you want to focus on. For instance, you could be building a PC app but want a Companion App for smartphones. Having to mention it in every task would get annoying quickly, and labels feel out of place.

In Koma, you can just create areas, which are "projects inside projects", giving you and your agents instant context for each task.

### Status, Type, Label, Priority and Effort

Most open source tools I tested before building Koma had the same issue : they lacked at least one of these axis.

- **Status** is the "when" : triage, pending, current, review… or anything else you can think about.
- **Type** is the "what" : is a task a feature implementation, a bug or an improvement to an existing feature ?
- **Labels** are the extra info, a free-form tag system for things that don’t fit neatly into Status and Type. The built-in ones are **Quick Wins**, **In Consideration**, **If Necessary** and **Design**.
  - **Quick Wins** is for those simple, straightforward and well-defined tasks that you can just give your agents and usually get the result you want in a single round.
  - **In Consideration** is for these features you might want to implement at some point but you want out of your way until that time.
  - **If Necessary** is for these features that *could* fill a gap you noticed, but aren’t worth the effort until you’re sure they’re actually needed - same idea as **In Consideration**, but different approaches.
  - **Design** is to signal your agents that this specific task requires a design talk that the task doesn’t capture so you can, for instance, tell them to "tackle any task not labelled Design, in priority order".
- **Priority** is a scale of 1 to 10 that helps you and agent decide what to tackle next.
- **Effort** is set by your agent. It’s a loose estimation of the straightforwardness of a task. This gives you an additional axis compared to Priority, and also helps you decide if you should use a cheaper model for these tasks instead.

## Installation

TBD

## Architecture

TBD
