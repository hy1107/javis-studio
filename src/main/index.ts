import { runDesktop } from './desktop'
import { app, dialog, shell } from 'electron'
import { createServerApp } from '../../main.ts'

if (app.requestSingleInstanceLock()) {
  runDesktop(createServerApp({ app, dialog, shell }))
} else {
  app.quit()
}
