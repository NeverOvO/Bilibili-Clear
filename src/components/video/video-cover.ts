import { fetchVideoDetails } from './video-info'

/** 根据 aid 获取视频封面地址 */
export const getVideoCoverUrlByAid = async (aid: string) => {
  const { pic } = await fetchVideoDetails(aid)
  if (typeof pic !== 'string' || !/^(?:https?:)?\/\//i.test(pic)) {
    throw new Error('视频封面暂时不可用')
  }
  const url = new URL(pic, 'https://www.bilibili.com')
  if (!/(^|\.)(hdslb\.com|bilibili\.com)$/i.test(url.hostname)) {
    throw new Error('视频封面地址异常')
  }
  url.protocol = 'https:'
  return url.href
}

/** 根据 aid 下载视频封面为 Blob */
export const getBlobByAid = async (aid: string) => {
  const url = await getVideoCoverUrlByAid(aid)
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error('视频封面下载失败')
  }
  return response.blob()
}
