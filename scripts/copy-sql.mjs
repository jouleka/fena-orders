import { copyFile, readdir } from 'node:fs/promises'

for (const name of await readdir('server')) {
  if (name.endsWith('.sql')) await copyFile(`server/${name}`, `dist/server/${name}`)
}
