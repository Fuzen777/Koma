import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type HTMLAttributes,
  type PointerEvent,
  type MouseEvent,
  type ReactNode,
} from "react"
import { AnimatePresence } from "motion/react"
import { getTaskDetail } from "../api"
import type { ProjectConfig } from "../bindings/ProjectConfig"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import type { TaskPreview } from "../bindings/TaskPreview"
import type { TaskRecord } from "../bindings/TaskRecord"
import type { AnchorRect } from "../hoverPreview"
import {
  TASK_HOVER_DELAY_MS,
  TaskHoverContext,
  TaskReferenceScopeContext,
  clearFocusedTaskTarget,
  clearHoveredTaskTarget,
  findTaskRecord,
  rectToAnchor,
  setFocusedTaskTarget,
  setHoveredTaskTarget,
  useTaskHover,
  type TaskHoverContextValue,
  type TaskHoverTarget,
} from "../taskHover"
import { getProjectColor, splitTaskId } from "../projectColor"
import { useProjects } from "../queries"
import { toTaskPreview } from "../taskUtils"
import { HoverPreviewCard } from "./HoverPreviewCard"

interface OpenCard {
  preview: TaskPreview
  anchor: AnchorRect
  projectConfig?: ProjectConfig
}

interface TaskHoverProviderProps {
  tasks: ReadonlyArray<TaskRecord>
  projects: ReadonlyArray<ProjectSummary>
  children: ReactNode
}

/** Owns the app's single task hover card. Every task reference opens it through this provider. */
export function TaskHoverProvider({ tasks, projects, children }: TaskHoverProviderProps) {
  const [openCard, setOpenCard] = useState<OpenCard | null>(null)
  const timerRef = useRef<number | null>(null)
  const targetElementRef = useRef<HTMLElement | null>(null)
  const suppressedRef = useRef<Set<string>>(new Set())
  const tasksRef = useRef(tasks)
  const projectsRef = useRef(projects)

  useEffect(() => {
    tasksRef.current = tasks
    projectsRef.current = projects
  }, [tasks, projects])

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(() => clearTimer, [clearTimer])

  const hide = useCallback(() => {
    clearTimer()
    targetElementRef.current = null
    setOpenCard(null)
  }, [clearTimer])

  const hideFor = useCallback(
    (element: HTMLElement) => {
      if (targetElementRef.current === element) {
        hide()
      }
    },
    [hide],
  )

  const scheduleShow = useCallback(
    (target: TaskHoverTarget, element: HTMLElement) => {
      clearTimer()
      if (suppressedRef.current.size > 0) {
        return
      }
      targetElementRef.current = element
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        const resolve = async (): Promise<TaskPreview | null> => {
          const known = tasksRef.current
          const record =
            target.record ?? findTaskRecord(known, target.taskId, target.projectUid)
          if (record) {
            return toTaskPreview(record, known)
          }
          try {
            const detail = await getTaskDetail(target.taskId, target.projectUid ?? null)
            return toTaskPreview(detail.record, known)
          } catch {
            return null
          }
        }
        void resolve().then((preview) => {
          if (
            !preview ||
            targetElementRef.current !== element ||
            !element.isConnected ||
            suppressedRef.current.size > 0
          ) {
            return
          }
          setOpenCard({
            preview,
            anchor: rectToAnchor(element.getBoundingClientRect()),
            projectConfig: projectsRef.current.find((p) => p.uid === preview.project_uid)
              ?.config,
          })
        })
      }, TASK_HOVER_DELAY_MS)
    },
    [clearTimer],
  )

  const setSuppressed = useCallback(
    (key: string, suppressed: boolean) => {
      if (suppressed) {
        suppressedRef.current.add(key)
        hide()
      } else {
        suppressedRef.current.delete(key)
      }
    },
    [hide],
  )

  const value = useMemo<TaskHoverContextValue>(
    () => ({ scheduleShow, hide, hideFor, setSuppressed }),
    [scheduleShow, hide, hideFor, setSuppressed],
  )

  return (
    <TaskHoverContext.Provider value={value}>
      {children}
      <AnimatePresence>
        {openCard ? (
          <HoverPreviewCard
            key={openCard.preview.id}
            preview={openCard.preview}
            anchor={openCard.anchor}
            projectConfig={openCard.projectConfig}
            onClose={hide}
          />
        ) : null}
      </AnimatePresence>
    </TaskHoverContext.Provider>
  )
}

type TaskReferenceElement = "div" | "span" | "tr" | "li" | "button"

interface TaskReferenceProps extends HTMLAttributes<HTMLElement> {
  /** The referenced task's ID or alias; without one the element renders without a hover card. */
  taskId: string | null | undefined
  projectUid?: string | null
  record?: TaskRecord
  as?: TaskReferenceElement
  type?: "button"
  /** Turns the hover card off, e.g. where the reference is the task already on screen. */
  showPreview?: boolean
}

/**
 * Makes an element (card, row, chip, button) a reference to a task: resting the pointer on it
 * opens the shared hover card. Task IDs inside it render through `TaskId` as plain text.
 */
export function TaskReference({
  taskId,
  projectUid,
  record,
  as = "span",
  showPreview = true,
  onPointerEnter,
  onPointerLeave,
  onPointerDown,
  onContextMenu,
  onFocus,
  onBlur,
  children,
  ...rest
}: TaskReferenceProps) {
  const hover = useTaskHover()
  const enabled = Boolean(hover && taskId && showPreview)
  const lastTargetRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const lastTarget = lastTargetRef
    return () => {
      if (lastTarget.current) {
        hover?.hideFor(lastTarget.current)
        clearHoveredTaskTarget(lastTarget.current)
        clearFocusedTaskTarget(lastTarget.current)
      }
    }
  }, [hover])

  const Element = as
  return (
    <Element
      {...rest}
      onPointerEnter={(event: PointerEvent<HTMLElement>) => {
        onPointerEnter?.(event)
        if (taskId) {
          lastTargetRef.current = event.currentTarget
          setHoveredTaskTarget({ taskId, projectUid, record }, event.currentTarget)
        }
        if (enabled && hover && taskId) {
          lastTargetRef.current = event.currentTarget
          hover.scheduleShow({ taskId, projectUid, record }, event.currentTarget)
        }
      }}
      onPointerLeave={(event: PointerEvent<HTMLElement>) => {
        onPointerLeave?.(event)
        clearHoveredTaskTarget(event.currentTarget)
        hover?.hide()
      }}
      onFocus={(event: FocusEvent<HTMLElement>) => {
        onFocus?.(event)
        if (taskId) {
          lastTargetRef.current = event.currentTarget
          setFocusedTaskTarget({ taskId, projectUid, record }, event.currentTarget)
        }
      }}
      onBlur={(event: FocusEvent<HTMLElement>) => {
        onBlur?.(event)
        const related = event.relatedTarget as Node | null
        if (!related || !event.currentTarget.contains(related)) {
          clearFocusedTaskTarget(event.currentTarget)
        }
      }}
      onPointerDown={(event: PointerEvent<HTMLElement>) => {
        onPointerDown?.(event)
        hover?.hide()
      }}
      onContextMenu={(event: MouseEvent<HTMLElement>) => {
        onContextMenu?.(event)
        hover?.hide()
      }}
    >
      <TaskReferenceScopeContext.Provider value>{children}</TaskReferenceScopeContext.Provider>
    </Element>
  )
}

interface TaskIdProps {
  id: string
  projectUid?: string | null
  record?: TaskRecord
  className?: string
  showPreview?: boolean
  /** Tints the project prefix in the project's color, where tasks from several projects mix. */
  tintPrefix?: boolean
}

/**
 * Prints a task ID. Inside a `TaskReference` it is plain text; on its own it is a reference
 * with the hover card. This is the only place task IDs are rendered.
 */
export function TaskId({
  id,
  projectUid,
  record,
  className,
  showPreview = true,
  tintPrefix = false,
}: TaskIdProps) {
  const insideReference = useContext(TaskReferenceScopeContext)
  const { data: projects } = useProjects()
  const ownerUid = record?.project_uid ?? projectUid
  const tint = tintPrefix
    ? getProjectColor(projects?.find((project) => project.uid === ownerUid)?.config)
    : null
  const { prefix, rest } = splitTaskId(id)
  const content = tint ? (
    <>
      <span style={{ color: tint }}>{prefix}</span>
      {rest}
    </>
  ) : (
    id
  )
  if (insideReference) {
    return <span className={`whitespace-nowrap ${className ?? ""}`}>{content}</span>
  }
  return (
    <TaskReference
      taskId={id}
      projectUid={projectUid}
      record={record}
      showPreview={showPreview}
      className={className}
    >
      {content}
    </TaskReference>
  )
}
