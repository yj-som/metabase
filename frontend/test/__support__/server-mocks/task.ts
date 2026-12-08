import fetchMock from "fetch-mock";

import type {
  ListTaskRunsResponse,
  ListTasksResponse,
  Task,
  TaskCountsResponse,
  TaskInfo,
  TaskRunExtended,
} from "metabase-types/api";

import type { MockRequestOpts } from "./types";

export function setupTaskCountsEndpoint(
  response: TaskCountsResponse = { tasks: 0, runs: 0 },
  opts?: MockRequestOpts,
) {
  fetchMock.get("path:/api/task/counts", response, opts);
}

export function setupTaskCountsErrorEndpoint() {
  fetchMock.get("path:/api/task/counts", { status: 500 });
}

export function setupTasksEndpoints(
  response: ListTasksResponse,
  opts?: MockRequestOpts,
) {
  fetchMock.get("path:/api/task", response, opts);
  response.data.forEach((task) => setupTaskEndpoint(task));
}

export function setupTaskEndpoint(task: Task, opts?: MockRequestOpts) {
  fetchMock.get(`path:/api/task/${task.id}`, task, opts);
}

export function setupUniqueTasksEndpoint(
  tasks: string[],
  opts?: MockRequestOpts,
) {
  fetchMock.get(`path:/api/task/unique-tasks`, tasks, opts);
}

export function setupTasksInfoEndpoint(
  taskInfo: TaskInfo,
  opts?: MockRequestOpts,
) {
  fetchMock.get("path:/api/task/info", taskInfo, opts);
}

export function setupTaskRunsEndpoints(
  response: ListTaskRunsResponse,
  opts?: MockRequestOpts,
) {
  fetchMock.get("path:/api/task/runs", response, opts);
  fetchMock.get("path:/api/task/runs/entities", []);
}

export function setupTaskRunEndpoint(
  taskRun: TaskRunExtended,
  opts?: MockRequestOpts,
) {
  fetchMock.get(`path:/api/task/runs/${taskRun.id}`, taskRun, opts);
}
