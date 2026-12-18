export const IPC_CHANNELS = {
  SETTINGS_GET: 'swf:settings:get',
  SETTINGS_UPDATE: 'swf:settings:update',
  SETTINGS_VERIFY_PIN: 'swf:settings:verify-pin',

  FRAMES_LIST: 'swf:frames:list',
  FRAMES_LIST_KIOSK: 'swf:frames:list-kiosk',
  FRAMES_PICK_AND_ANALYZE: 'swf:frames:pick-and-analyze',
  FRAMES_SAVE: 'swf:frames:save',
  FRAMES_SET_PRICE: 'swf:frames:set-price',
  FRAMES_DELETE: 'swf:frames:delete',

  EVENTS_LIST: 'swf:events:list',
  EVENTS_CREATE: 'swf:events:create',
  EVENTS_UPDATE: 'swf:events:update',
  EVENTS_DELETE: 'swf:events:delete',
  EVENTS_LIST_FRAMES: 'swf:events:list-frames',
  EVENTS_OPEN_FOLDER: 'swf:events:open-folder',

  SESSION_CREATE: 'swf:session:create',
  SESSION_SAVE_CAPTURE: 'swf:session:save-capture',
  SESSION_SAVE_LIVE_VIDEO: 'swf:session:save-live-video',
  SESSION_COMPOSITE: 'swf:session:composite',
  SESSION_GENERATE_QR: 'swf:session:generate-qr',

  CAMERA_PICK_HOTFOLDER: 'swf:camera:pick-hotfolder',
  CAMERA_HOTFOLDER_START: 'swf:camera:hotfolder-start',
  CAMERA_HOTFOLDER_STOP: 'swf:camera:hotfolder-stop',
  CAMERA_HOTFOLDER_PHOTO: 'swf:camera:hotfolder-photo',

  CAMERA_DSLR_STATUS: 'swf:camera:dslr-status',
  CAMERA_DSLR_LAUNCH: 'swf:camera:dslr-launch',
  CAMERA_DSLR_START_LIVEVIEW: 'swf:camera:dslr-start-liveview',
  CAMERA_DSLR_STOP_LIVEVIEW: 'swf:camera:dslr-stop-liveview',
  CAMERA_DSLR_LIVEVIEW_FRAME: 'swf:camera:dslr-liveview-frame',
  CAMERA_DSLR_CAPTURE: 'swf:camera:dslr-capture',
  CAMERA_DSLR_TEST_CAPTURE: 'swf:camera:dslr-test-capture',
  CAMERA_DSLR_OPEN_DOWNLOAD: 'swf:camera:dslr-open-download',

  PAYMENT_VALIDATE_VOUCHER: 'swf:payment:validate-voucher',
  PAYMENT_REDEEM_VOUCHER: 'swf:payment:redeem-voucher',
  PAYMENT_GENERATE_MOCK_QRIS: 'swf:payment:generate-mock-qris',

  PRINTER_LIST: 'swf:printer:list',
  PRINTER_CAPABILITIES: 'swf:printer:capabilities',
  PRINTER_OPEN_PREFERENCES: 'swf:printer:open-preferences',
  PRINTER_PRINT: 'swf:printer:print',
  PRINTER_TEST_PRINT: 'swf:printer:test-print',
  PRINTER_LOGS: 'swf:printer:logs',

  SYNC_LIST_JOBS: 'swf:sync:list-jobs',
  SYNC_GET_STATUS: 'swf:sync:get-status',
  SYNC_TRIGGER_NOW: 'swf:sync:trigger-now',
  SYNC_RETRY_JOB: 'swf:sync:retry-job',
  SYNC_RETRY_ALL: 'swf:sync:retry-all',
  SYNC_TEST_CONNECTION: 'swf:sync:test-connection',
  SYNC_CLEAR_COMPLETED: 'swf:sync:clear-completed',

  GALLERY_LIST_LOCAL: 'swf:gallery:list-local',
  GALLERY_DELETE_LOCAL: 'swf:gallery:delete-local',
  GALLERY_REPRINT: 'swf:gallery:reprint',
  GALLERY_REUPLOAD: 'swf:gallery:reupload',
  GALLERY_OPEN_SESSION_FOLDER: 'swf:gallery:open-session-folder',
  GALLERY_CLEANUP_TEMP: 'swf:gallery:cleanup-temp',
  GALLERY_EXPORT_CSV: 'swf:gallery:export-csv',

  BRANDING_PICK_BACKGROUND: 'swf:branding:pick-background',
  BRANDING_PICK_LOGO: 'swf:branding:pick-logo',

  APP_GET_PATHS: 'swf:app:get-paths',
  APP_OPEN_FOLDER: 'swf:app:open-folder',
  APP_TOGGLE_FULLSCREEN: 'swf:app:toggle-fullscreen',
  APP_EXIT_TO_DESKTOP: 'swf:app:exit-to-desktop'
} as const
