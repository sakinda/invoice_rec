import type { VercelRequest, VercelResponse } from '@vercel/node'
import { ListObjectsV2Command, type ListObjectsV2CommandOutput } from '@aws-sdk/client-s3'
import { getR2Client, isIgnoredObjectKey, verifyDashboardAuth } from '../_r2.js'

type TreeNode = {
  name: string
  path: string
  type: 'folder' | 'file'
  ext?: string
  size?: number
  lastModified?: string
  fileCount?: number
  children?: TreeNode[]
}

function isYearLike(name: string): boolean {
  return /^(19|20)\d{2}(\b|[-_年/.])/.test(name.trim())
}

function sortNodes(nodes: TreeNode[]): TreeNode[] {
  nodes.sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === 'folder' ? -1 : 1
    }
    if (a.type === 'folder' && isYearLike(a.name) && isYearLike(b.name)) {
      // 年份/年月目录按最新优先降序排列（如 2026 在 2025 前）
      return b.name.localeCompare(a.name, 'zh-CN', { numeric: true, sensitivity: 'base' })
    }
    return a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' })
  })

  for (const node of nodes) {
    if (node.type === 'folder' && node.children) {
      sortNodes(node.children)
      node.fileCount = node.children.reduce((acc, child) => {
        return acc + (child.type === 'file' ? 1 : child.fileCount ?? 0)
      }, 0)
    }
  }

  return nodes
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ error: 'Method Not Allowed' })
  }

  const config = verifyDashboardAuth(req, res)
  if (!config) return

  try {
    const client = getR2Client(config)
    const rootChildren: TreeNode[] = []
    const folderMap = new Map<string, TreeNode>()
    let totalFiles = 0
    let continuationToken: string | undefined = undefined

    do {
      const resp: ListObjectsV2CommandOutput = await client.send(
        new ListObjectsV2Command({
          Bucket: config.bucketName,
          ContinuationToken: continuationToken,
          MaxKeys: 1000
        })
      )

      const contents = resp.Contents ?? []
      for (const obj of contents) {
        const key = obj.Key
        if (!key || isIgnoredObjectKey(key)) continue

        const parts = key.split('/').filter(Boolean)
        if (parts.length === 0) continue

        let currentList = rootChildren
        let currentPath = ''

        for (let i = 0; i < parts.length; i++) {
          const part = parts[i]
          const isLast = i === parts.length - 1
          currentPath = currentPath ? `${currentPath}/${part}` : part

          if (isLast) {
            const dotIdx = part.lastIndexOf('.')
            const ext = dotIdx > 0 ? part.slice(dotIdx + 1).toLowerCase() : ''
            currentList.push({
              name: part,
              path: key,
              type: 'file',
              ext,
              size: obj.Size ?? 0,
              lastModified: obj.LastModified ? obj.LastModified.toISOString() : undefined
            })
            totalFiles++
          } else {
            let folder = folderMap.get(currentPath)
            if (!folder) {
              folder = {
                name: part,
                path: currentPath,
                type: 'folder',
                fileCount: 0,
                children: []
              }
              folderMap.set(currentPath, folder)
              currentList.push(folder)
            }
            currentList = folder.children!
          }
        }
      }

      continuationToken = resp.IsTruncated ? resp.NextContinuationToken : undefined
    } while (continuationToken)

    const sortedTree = sortNodes(rootChildren)

    res.setHeader('Cache-Control', 'no-store')
    return res.status(200).json({
      tree: sortedTree,
      totalFiles,
      bucket: config.bucketName,
      updatedAt: Date.now()
    })
  } catch (err: any) {
    console.error('[R2 tree error]', err)
    return res.status(500).json({
      error: `读取 R2 目录失败: ${err?.message || String(err)}`
    })
  }
}
