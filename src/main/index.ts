import { runDesktop } from './desktop'
import { app } from 'electron'
import { join } from 'node:path'

if (app.requestSingleInstanceLock()) {
  runDesktop(require(join(app.getAppPath(), 'main.cjs')))
} else {
  app.quit()
}
