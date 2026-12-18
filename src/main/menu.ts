import { Menu, type MenuItemConstructorOptions } from 'electron'
import { FORMAT_ORDER, FORMATS } from '../shared/formats'
import type { MenuCommand, RecentFile } from '../shared/types'

export interface MenuDeps {
  isDev: boolean
  recentFiles: RecentFile[]
  onNewWindow: () => void
  onOpen: () => void
  onOpenRecent: (filePath: string) => void
  onClearRecent: () => void
  onAbout: () => void
  onOpenExternal: (url: string) => void
  sendCommand: (command: MenuCommand) => void
}

export function buildAppMenu(deps: MenuDeps): Menu {
  const isMac = process.platform === 'darwin'
  const command = (label: string, id: MenuCommand, accelerator?: string): MenuItemConstructorOptions => ({
    label,
    accelerator,
    click: () => deps.sendCommand(id)
  })

  const recentSubmenu: MenuItemConstructorOptions[] =
    deps.recentFiles.length === 0
      ? [{ label: 'No Recent Documents', enabled: false }]
      : [
          ...deps.recentFiles.map((file) => ({
            label: file.name,
            sublabel: file.path,
            click: () => deps.onOpenRecent(file.path)
          })),
          { type: 'separator' },
          { label: 'Clear Recent', click: deps.onClearRecent }
        ]

  const exportSubmenu: MenuItemConstructorOptions[] = [
    { label: 'Image', enabled: false },
    command('SVG Image…', 'export-svg'),
    command('PNG Image…', 'export-png'),
    command('PDF Document…', 'export-pdf'),
    { type: 'separator' },
    { label: 'Chemical Format', enabled: false },
    ...FORMAT_ORDER.map(
      (format): MenuItemConstructorOptions => ({
        label: `${FORMATS[format].label}…`,
        click: () => deps.sendCommand(`export-${format}`)
      })
    )
  ]

  const template: MenuItemConstructorOptions[] = []

  if (isMac) {
    template.push({
      label: 'Bondline',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    })
  }

  template.push({
    label: 'File',
    submenu: [
      { label: 'New Window', accelerator: 'CmdOrCtrl+N', click: deps.onNewWindow },
      { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: deps.onOpen },
      { label: 'Open Recent', submenu: recentSubmenu },
      { type: 'separator' },
      command('Save', 'save', 'CmdOrCtrl+S'),
      command('Save As…', 'save-as', 'CmdOrCtrl+Shift+S'),
      { label: 'Export', submenu: exportSubmenu },
      { type: 'separator' },
      command('Print…', 'print', 'CmdOrCtrl+P'),
      { type: 'separator' },
      { role: 'close' },
      ...(!isMac ? ([{ type: 'separator' }, { role: 'quit' }] as MenuItemConstructorOptions[]) : [])
    ]
  })

  template.push({
    label: 'Edit',
    submenu: [
      command('Undo', 'undo', 'CmdOrCtrl+Z'),
      command('Redo', 'redo', isMac ? 'Cmd+Shift+Z' : 'Ctrl+Shift+Z'),
      { type: 'separator' },
      command('Copy Structure as Image', 'copy-image', 'CmdOrCtrl+Shift+C'),
      command('Copy SMILES', 'copy-smiles')
    ]
  })

  template.push({
    label: 'View',
    submenu: [
      command('Zoom In', 'zoom-in', 'CmdOrCtrl+='),
      command('Zoom Out', 'zoom-out', 'CmdOrCtrl+-'),
      command('Reset Zoom', 'reset-zoom', 'CmdOrCtrl+0'),
      { type: 'separator' },
      command('Toggle Properties Panel', 'toggle-properties', 'CmdOrCtrl+Alt+P'),
      { type: 'separator' },
      { role: 'togglefullscreen' },
      ...(deps.isDev
        ? ([
            { type: 'separator' },
            { role: 'reload' },
            { role: 'toggleDevTools' }
          ] as MenuItemConstructorOptions[])
        : [])
    ]
  })

  template.push({
    label: 'Window',
    submenu: [
      { role: 'minimize' },
      { role: 'zoom' },
      ...(isMac
        ? ([{ type: 'separator' }, { role: 'front' }] as MenuItemConstructorOptions[])
        : ([{ role: 'close' }] as MenuItemConstructorOptions[]))
    ]
  })

  template.push({
    label: 'Help',
    submenu: [
      {
        label: 'Ketcher Documentation',
        click: () => deps.onOpenExternal('https://github.com/epam/ketcher#readme')
      },
      { type: 'separator' },
      { label: 'About Bondline', click: deps.onAbout }
    ]
  })

  return Menu.buildFromTemplate(template)
}
