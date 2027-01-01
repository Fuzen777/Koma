import { useState } from "react"
import { Link2, Paperclip, Search } from "lucide-react"
import { Badge, Input } from "@fuzen/ui/react"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { TaskChoice, TaskChoiceGroup } from "../projectTemplates"
import { strings } from "../strings"
import { matchesTaskTextQuery } from "../taskUtils"
import { TaskId, TaskReference } from "./TaskReference"
import { TypeBadge } from "./TypeBadge"

const copy = strings.projectTemplates

/** Shorter lists are read at a glance, so they get no filter. */
const FILTER_FROM = 15

/** Tasks to tick, in groups whose own box ticks or clears them all. */
export function TaskChoiceList({
  groups,
  config,
  ticked,
  onChange,
}: {
  groups: ReadonlyArray<TaskChoiceGroup>
  /** Of the project the tasks are in, for their types. */
  config: ProjectConfig
  /** `internal_uid` of each ticked task. */
  ticked: ReadonlySet<string>
  onChange: (ticked: ReadonlySet<string>) => void
}) {
  const [filter, setFilter] = useState("")
  const total = groups.reduce((sum, group) => sum + group.choices.length, 0)
  const shown = groups
    .map((group) => ({
      ...group,
      choices: group.choices.filter((choice) => matchesTaskTextQuery(choice.record, filter)),
    }))
    .filter((group) => group.choices.length > 0)

  const toggle = (choices: ReadonlyArray<TaskChoice>, on: boolean) => {
    const next = new Set(ticked)
    for (const choice of choices) {
      if (on && !choice.disabled) {
        next.add(choice.record.internal_uid)
      } else {
        next.delete(choice.record.internal_uid)
      }
    }
    onChange(next)
  }

  return (
    <div className="flex flex-col gap-3">
      {total >= FILTER_FROM ? (
        <Input
          type="search"
          value={filter}
          placeholder={copy.filterPlaceholder}
          leading={<Search className="size-3.5" aria-hidden="true" />}
          onChange={(event) => setFilter(event.target.value)}
        />
      ) : null}
      {shown.length === 0 ? <p className="text-xs text-fg-muted">{copy.noMatches}</p> : null}
      {shown.map((group) => {
        const available = group.choices.filter((choice) => !choice.disabled)
        const count = available.filter((choice) => ticked.has(choice.record.internal_uid)).length
        return (
          <section key={group.id} className="overflow-hidden rounded-lg border border-line">
            <label className="flex cursor-pointer items-center gap-2.5 bg-bg px-3 py-2 text-[13px]">
              <input
                type="checkbox"
                checked={count > 0 && count === available.length}
                disabled={available.length === 0}
                ref={(box) => {
                  if (box) {
                    box.indeterminate = count > 0 && count < available.length
                  }
                }}
                onChange={() => toggle(group.choices, count < available.length)}
              />
              <span className="font-medium text-fg">{group.label}</span>
              <span className="text-xs text-fg-muted tabular-nums">
                {copy.groupSelected(count, group.choices.length)}
              </span>
            </label>
            <ul>
              {group.choices.map((choice) => {
                const { record, present, missing, disabled } = choice
                const files = (record.task.files ?? []).filter((file) => !file.comment_id).length
                return (
                  <li key={record.internal_uid} className="border-t border-line">
                    <label
                      className={`flex items-center gap-2.5 px-3 py-1.5 text-[13px] ${
                        disabled ? "opacity-60" : "cursor-pointer hover:bg-input"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={ticked.has(record.internal_uid)}
                        disabled={disabled}
                        onChange={(event) => toggle([choice], event.target.checked)}
                      />
                      <TaskReference
                        taskId={record.task.id}
                        projectUid={record.project_uid}
                        record={record}
                        className="shrink-0 font-mono text-xs text-fg-muted"
                      >
                        <TaskId id={record.task.id} projectUid={record.project_uid} />
                      </TaskReference>
                      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="min-w-0 flex-[1_1_12rem] break-words text-fg">
                          {record.task.title}
                        </span>
                        <span className="ml-auto flex flex-wrap items-center gap-1.5">
                          {present ? (
                            <Badge
                              tone="success"
                              icon={disabled ? <Link2 aria-hidden="true" /> : undefined}
                            >
                              {present}
                            </Badge>
                          ) : null}
                          {missing.map((text) => (
                            <Badge key={text} tone="warning">
                              {text}
                            </Badge>
                          ))}
                          {files > 0 ? (
                            <Badge icon={<Paperclip aria-hidden="true" />}>{files}</Badge>
                          ) : null}
                          <TypeBadge typeId={record.task.type} projectConfig={config} />
                        </span>
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
