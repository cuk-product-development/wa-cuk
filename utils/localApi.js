const LOCAL_API_ORIGIN = 'http://127.0.0.1:3007'

export function localApiUrl(path) {
  return new URL(path, LOCAL_API_ORIGIN).toString()
}
