import { createContext, useContext, useMemo } from "react"
import { api, apiRoot, type Workspace } from "../api"

export const VideoWorkspace = createContext<Workspace | null>(null)

export function useVideo() {
  const workspace = useContext(VideoWorkspace)
  if (!workspace) throw new Error("请选择视频工作区")
  return useMemo(() => {
    const path = "/workspaces/" + workspace.id + "/video"
    return {
      workspace,
      writable: workspace.role !== "viewer",
      root: apiRoot + path,
      request<T>(suffix:string, init?:RequestInit) {
        return api<T>(path + suffix, init)
      },
    }
  }, [workspace])
}
