// Text printed by the CLI, the server API, the store, the logo tools and the release guard.
// Two languages: en (default) and vi. Language order: settings.lang in the workspace, then STACKTALLY_LANG, then en.
// The web UI is not in this table: it is Vietnamese for now (see docs/architecture.md).
// A message is a string with {name} placeholders. A missing vi key falls back to en, a missing en key shows the key.

const en = {
  help: `stacktally — Know what renews.

Usage: stacktally [command] [--data <folder>] [--json]

  (no command)                start the local server and open the browser
  open                        same as no command; if it is already running, just open it
  start [--port N] [--no-open]    run the server (keep this window open)
  stop                        stop the server for this data folder
  status                      is the server running, and on which port
  doctor                      health checks: Node version, data, backups, .env
  demo [--port N] [--no-open]     build a fictional demo workspace in your user folder (StackTally-demo) and open it
  validate                    check all data
  apply <ops.json> [--dry] [--by name]    write changes (a backup is taken first)
  find <text>                 search records
  summary                     Claude usage, charges in the next 30 days, this month, risks
  risks                       places where losing one thing breaks many
  import-csv <profile> <file.csv> [--ev id] [--dry]    import a bank statement
  match                       suggest matches for unmatched transactions
  export <ledger|subscriptions|domains|accounts|websites> [--from D --to D --card id --out file]
  inbox                       files waiting in imports/inbox
  backups                     list backups
  logo list                   providers that have no logo yet
  logo add <provider> [--slug s] [--from simpleicons|thesvg] [--file f.svg] [--color #rrggbb] [--force]
                              download one logo (the only command that uses the network), saved to <data>/logos/
  help                        show this text

Data folder: --data <folder>, else STACKTALLY_DATA, else %LOCALAPPDATA%\\StackTally (~/.stacktally elsewhere).
Language: settings.lang in the data file, else STACKTALLY_LANG (en or vi), else en.`,
  // server and CLI lifecycle
  alreadyRunning: 'stacktally is already running: {url}',
  started: 'stacktally is running at {url}\nData: {dir}\nClose this window or run "stacktally stop" to stop it.',
  startedDemo: 'Demo workspace (made-up data): {dir}\nStop it with: stacktally stop --data "{dir}"',
  openFailed: 'Could not open a browser. Open this address yourself: {url}',
  notRunning: 'stacktally is not running.',
  stopped: 'Stopped stacktally on port {port}.',
  statusRunning: 'Running: http://127.0.0.1:{port}/ · data {dir}',
  statusStopped: 'Not running · data {dir}',
  noData: 'No data in {dir}. Run "stacktally" once to create it, or pass --data <folder>.',
  badShape: 'The data file has the wrong structure:',
  notArray: '{c} is not an array',
  serverStatus: 'The server answered with status {status}',
  // demo
  demoBuilt: 'Demo workspace: {file} ({n} records).',
  demoReal: 'This folder already holds real data, not overwriting it: {dir}',
  demoLink: 'Refusing to use {dir}: it is a link (symlink). Delete the link or pick another folder with --data.',
  demoOwner: 'Refusing to use {dir}: it belongs to another user. Pick another folder with --data.',
  demoRunning: 'Demo is already running.',
  // doctor
  doctorData: 'Data: {dir}',
  doctorOk: 'OK  ',
  doctorFail: 'FAIL',
  doctorNode: 'Node 22 or newer',
  doctorValid: 'Data is valid',
  doctorRevision: 'revision {rev}',
  doctorBackups: 'Backups',
  doctorBackupsN: '{n} in backups/',
  doctorEnv: 'No password file in the data folder',
  doctorEnvBad: '.env is inside the data folder',
  doctorServer: 'Server',
  doctorServerOn: 'running on port {port}',
  doctorServerOff: 'stopped',
  // validate / apply / find / risks
  tagError: 'ERROR ',
  tagWarn: 'WARN  ',
  missingOps: 'Missing ops.json file',
  dryResult: '(dry) {n} changes, not written',
  noChanges: 'No changes.',
  written: 'Wrote revision {rev} ({n} changes, via {via}).',
  nothing: 'Nothing found.',
  noRisks: 'No concentration risks found.',
  // summary
  sumHead: 'revision {rev} — {time}',
  sumClaude: 'CLAUDE',
  sumDue: 'CHARGES IN THE NEXT 30 DAYS',
  sumMonth: 'Spent in month {m}: {spent} | forecast for the month: {forecast} | recurring per month: {rec}',
  sumUnknown: ' ({n} items without a price are not counted)',
  sumVerify: 'To verify: {n} records · Concentration risks: {r}',
  // import / match / export / inbox / backups
  noProfile: 'There is no csvProfile "{id}" in settings.csvProfiles',
  csvDry: '{n} new transactions, skipped lines: {skipped}',
  csvNone: 'none',
  csvWritten: '{n} new transactions. Wrote revision {rev}.',
  dupSuspect: 'Possible duplicate: {pair}',
  noView: 'No such table: {view} (ledger | subscriptions | domains | accounts | websites)',
  exportInside: 'Not exporting into the stacktally data folder ({dir}). Pick another folder with --out.',
  exportExists: 'The file already exists, not overwriting: {file}. Pick another name with --out.',
  exportDone: '{n} rows{total} → {file}',
  exportTotal: ', total {total}',
  inboxEmpty: 'imports/inbox is empty.',
  inboxCount: '{n} files waiting to be imported.',
  noBackups: 'No backups yet.',
  // logo (CLI)
  logoStMissing: 'file missing',
  logoStUnlinked: 'available, not linked',
  logoStNone: 'none',
  logoListFooter: '{n}/{total} providers have no logo (the UI shows a letter instead).',
  logoNeedName: 'Missing name: stacktally logo add <provider>',
  logoAmbiguous: 'There are {n} providers named "{q}". Use the id (prov_...) to pick one.',
  logoSaved: 'Saved {file} (colour {color}).',
  logoUnlinked: 'There is no provider "{q}" yet: the logo is saved but not linked. When you create the provider, set its logo field to {slug}.',
  logoLinked: 'Linked logo "{slug}" to {name} (revision {rev}).',
  logoAlready: '{name} already points to logo "{slug}".',
  logoTrademark: 'Logos are trademarks of their owners. Use them only to recognise the service.',
  logoUsage: 'Usage: stacktally logo list | stacktally logo add <provider> [--slug s] [--from simpleicons|thesvg] [--file f.svg]',
  // server API
  srvHost: 'Wrong host name.',
  srvOrigin: 'A request from another site was blocked.',
  srvHeader: 'The x-stacktally header is missing.',
  srvSession: 'The session has expired. Reload the page.',
  srvDataBroken: 'The data file is damaged.',
  srvNeedJson: 'JSON is required.',
  srvBadJson: 'Could not read the JSON.',
  srvNeedOps: 'The ops list is missing.',
  srvNeedRev: 'baseRev is missing (an integer, 0 or more): every write must say which revision it is based on.',
  srvNoRoute: 'No such route.',
  srvReadOnly: 'Read-only.',
  srvNotFound: 'Not found.',
  srvError: 'Server error: {msg}',
  srvTooBig: 'The request body is too large.',
  // store
  stCorrupt: 'The data file is damaged ({msg}). Restore the latest copy from the backups/ folder.',
  stCorruptShort: 'The data file is damaged ({msg}).',
  stLocked: 'Another write is in progress. Try again in a few seconds.',
  stLockFail: 'Could not take the write lock.',
  stInvalid: 'The data is not valid, nothing was written: {list}',
  stConflict: 'The data has changed to revision {rev}.',
  stLegacyRunning: 'A stacktally of the old version is still running on {dir}. Stop it first, then run again. Nothing was changed.',
  stLegacyBoth: 'Both data/acc.json and data/stacktally.json exist in {dir}. Nothing was changed. Keep the one you want, move the other one away, and run again.',
  stMigrated: 'Renamed data/acc.json to data/stacktally.json (a copy is kept in backups/{name}).',
  // logos
  svgUnreadable: 'Could not read the SVG file.',
  svgTooBig: 'The SVG file is larger than 100 KB.',
  svgNotSvg: 'This is not an SVG file (it must start with <svg and end with </svg>).',
  svgDoctype: 'The SVG has a DOCTYPE or ENTITY. Refused.',
  svgPI: 'The SVG has a processing instruction (<?...?>). Refused.',
  svgScript: 'The SVG has a <script> tag. Refused.',
  svgForeign: 'The SVG has a <foreignObject> tag. Refused.',
  svgEmbed: 'The SVG embeds outside content (iframe, object, embed, audio, video). Refused.',
  svgEvent: 'The SVG has an event attribute (onclick, onload...). Refused.',
  svgJs: 'The SVG has a javascript: address. Refused.',
  svgHref: 'The SVG points outside itself with href or xlink:href. Refused.',
  svgAnimHref: 'The SVG changes an href with an animation. Refused.',
  svgImport: 'The SVG has @import. Refused.',
  svgUrl: 'The SVG calls url(...) to the outside. Refused.',
  logoBadSlug: 'The logo name "{slug}" cannot be used: only a-z, 0-9 and "-", at most 64 characters. Set a name with --slug.',
  logoBadFrom: '--from accepts only simpleicons or thesvg.',
  logoBadColor: '--color must look like #rrggbb.',
  logoExists: '{target} already exists. Add --force to replace it.',
  logoBadFile: 'The SVG must be a regular file, at most 100 KB.',
  logoSiNone: 'Simple Icons has no "{slug}". Try --slug <other name>, --from thesvg, or --file <file.svg>.',
  logoSvgNone: 'theSVG has no "{slug}". Try --slug <other name>, --from simpleicons, or --file <file.svg>.',
  logoDownload: 'Downloading {url}',
  logoDownloadColor: 'Downloading {url} (to read the brand colour)',
  logoHost: 'This download address is not on the allowed list: {url}',
  logoRedirect: 'The server redirected to an unexpected address: {url}',
  logoFetch: 'Downloading {url} failed (status {status}).',
  logoDlBig: 'The downloaded file is too large.',
  logoNotSvg: 'This is not an SVG file.',
  // release guard (scripts/check-clean.js)
  ccNoPrivate: 'No --private <real data folder> given: only generic keys and tokens are checked, not your emails, domains or card digits.',
  ccBadPrivate: 'The data file given with --private is not valid JSON. Its content is not shown.',
  ccNoData: 'No data file found in {dir} (looked for data/stacktally.json and data/acc.json).',
  ccHit: '{loc}  {rule}',
  ccDone: '{files} files scanned{priv}: {result}.',
  ccDonePriv: ', {n} private words',
  ccHistoryDone: '{commits} commits and {blobs} file versions scanned{priv}: {result}.',
  ccClean: 'clean',
  ccDirty: '{n} places to fix',
  ccNoGit: 'This is not a git repository: {dir}',
  ccRuleKey: 'private key',
  ccRuleApi: 'API key (OpenAI/Anthropic style)',
  ccRuleGh: 'GitHub token',
  ccRuleAws: 'AWS key',
  ccRuleGoogle: 'Google API key',
  ccRuleInvisible: 'invisible character',
  ccRulePrivate: 'private identifier',
  ccRuleCard: 'card last 4',
  ccRuleMessage: 'commit message',
};

const vi = {
  help: `stacktally — Know what renews.

Dùng:  stacktally [lệnh] [--data <thư mục>] [--json]

  (không lệnh)                chạy server trên máy và mở trình duyệt
  open                        như không lệnh; nếu đang chạy thì chỉ mở trình duyệt
  start [--port N] [--no-open]    chạy server (cửa sổ này phải để mở)
  stop                        tắt server của thư mục dữ liệu này
  status                      server có đang chạy không, ở cổng nào
  doctor                      kiểm tra sức khỏe: Node, dữ liệu, sao lưu, .env
  demo [--port N] [--no-open]     tạo dữ liệu mẫu (bịa) trong thư mục riêng của bạn (StackTally-demo) và mở ra xem
  validate                    kiểm tra toàn bộ dữ liệu
  apply <ops.json> [--dry] [--by tên]    ghi thay đổi (tự sao lưu)
  find <chữ>                  tìm bản ghi
  summary                     tóm tắt: Claude, sắp trừ 30 ngày, tiền tháng này, rủi ro
  risks                       chỗ nào mất một thứ là hỏng nhiều thứ
  import-csv <profile> <file.csv> [--ev id] [--dry]    nhập sao kê ngân hàng
  match                       gợi ý khớp giao dịch chưa khớp
  export <ledger|subscriptions|domains|accounts|websites> [--from D --to D --card id --out file]
  inbox                       file đang chờ nhập trong imports/inbox
  backups                     liệt kê các bản sao lưu
  logo list                   nhà cung cấp nào chưa có logo
  logo add <nhà cung cấp> [--slug s] [--from simpleicons|thesvg] [--file f.svg] [--color #rrggbb] [--force]
                              tải logo một lần (lệnh duy nhất gọi mạng), lưu vào <dữ liệu>/logos/
  help                        hiện bảng này

Thư mục dữ liệu: --data <thư mục>, không có thì STACKTALLY_DATA, không có nữa thì %LOCALAPPDATA%\\StackTally (~/.stacktally trên máy khác).
Ngôn ngữ: settings.lang trong file dữ liệu, không có thì STACKTALLY_LANG (en hoặc vi), không có nữa thì en.`,
  alreadyRunning: 'stacktally đang chạy: {url}',
  started: 'stacktally chạy ở {url}\nDữ liệu: {dir}\nĐóng cửa sổ này hoặc gõ "stacktally stop" để tắt.',
  startedDemo: 'Dữ liệu mẫu (bịa ra): {dir}\nTắt bằng: stacktally stop --data "{dir}"',
  openFailed: 'Không mở được trình duyệt. Bạn tự mở địa chỉ này: {url}',
  notRunning: 'stacktally không chạy.',
  stopped: 'Đã tắt stacktally ở cổng {port}.',
  statusRunning: 'Đang chạy: http://127.0.0.1:{port}/ · dữ liệu {dir}',
  statusStopped: 'Không chạy · dữ liệu {dir}',
  noData: 'Chưa có dữ liệu ở {dir}. Chạy "stacktally" một lần để tạo, hoặc dùng --data <thư mục>.',
  badShape: 'File dữ liệu sai cấu trúc:',
  notArray: '{c} không phải mảng',
  serverStatus: 'Server trả mã {status}',
  demoBuilt: 'Dữ liệu mẫu: {file} ({n} bản ghi).',
  demoReal: 'Thư mục này đã có dữ liệu thật, không ghi đè: {dir}',
  demoLink: 'Không dùng {dir}: đây là lối tắt (symlink). Xóa lối tắt hoặc chọn thư mục khác bằng --data.',
  demoOwner: 'Không dùng {dir}: thư mục này của người dùng khác. Chọn thư mục khác bằng --data.',
  demoRunning: 'Dữ liệu mẫu đang chạy.',
  doctorData: 'Dữ liệu: {dir}',
  doctorOk: 'OK  ',
  doctorFail: 'LỖI ',
  doctorNode: 'Node ≥ 22',
  doctorValid: 'Dữ liệu hợp lệ',
  doctorRevision: 'lần lưu {rev}',
  doctorBackups: 'Bản sao lưu',
  doctorBackupsN: '{n} bản trong backups/',
  doctorEnv: 'Không có file mật khẩu chung thư mục',
  doctorEnvBad: '.env nằm trong thư mục dữ liệu',
  doctorServer: 'Server',
  doctorServerOn: 'đang chạy ở cổng {port}',
  doctorServerOff: 'đang tắt',
  tagError: 'LỖI   ',
  tagWarn: 'CHÚ Ý ',
  missingOps: 'Thiếu file ops.json',
  dryResult: '(dry) {n} thay đổi, chưa ghi',
  noChanges: 'Không có thay đổi.',
  written: 'Đã ghi lần lưu {rev} ({n} thay đổi, qua {via}).',
  nothing: 'Không thấy.',
  noRisks: 'Không thấy rủi ro dồn một chỗ.',
  sumHead: 'lần lưu {rev} — {time}',
  sumClaude: 'CLAUDE',
  sumDue: 'SẮP TRỪ TIỀN (30 ngày)',
  sumMonth: 'Đã chi tháng {m}: {spent} | dự báo cả tháng: {forecast} | định kỳ/tháng: {rec}',
  sumUnknown: ' (chưa tính {n} khoản chưa có giá)',
  sumVerify: 'Cần xác minh: {n} bản ghi · Rủi ro dồn một chỗ: {r}',
  noProfile: 'Không có csvProfile {id} trong settings.csvProfiles',
  csvDry: '{n} giao dịch mới, bỏ qua dòng: {skipped}',
  csvNone: 'không',
  csvWritten: '{n} giao dịch mới. Đã ghi lần lưu {rev}.',
  dupSuspect: 'Nghi trùng: {pair}',
  noView: 'Bảng không có: {view} (ledger | subscriptions | domains | accounts | websites)',
  exportInside: 'Không xuất vào thư mục dữ liệu của stacktally ({dir}). Chọn thư mục khác bằng --out.',
  exportExists: 'File đã có, không ghi đè: {file}. Chọn tên khác bằng --out.',
  exportDone: '{n} dòng{total} → {file}',
  exportTotal: ', tổng {total}',
  inboxEmpty: 'imports/inbox trống.',
  inboxCount: '{n} file chờ nhập.',
  noBackups: 'Chưa có bản sao lưu.',
  logoStMissing: 'thiếu file',
  logoStUnlinked: 'có sẵn, chưa gắn',
  logoStNone: 'chưa có',
  logoListFooter: '{n}/{total} nhà cung cấp chưa có logo (giao diện hiện chữ cái thay thế).',
  logoNeedName: 'Thiếu tên: stacktally logo add <nhà cung cấp>',
  logoAmbiguous: 'Có {n} nhà cung cấp tên "{q}", dùng id (prov_...) để chọn.',
  logoSaved: 'Đã lưu {file} (màu {color}).',
  logoUnlinked: 'Chưa có nhà cung cấp "{q}": logo đã lưu nhưng chưa gắn. Khi tạo nhà cung cấp, điền trường logo = {slug}.',
  logoLinked: 'Đã gắn logo "{slug}" cho {name} (lần lưu {rev}).',
  logoAlready: '{name} đã trỏ tới logo "{slug}".',
  logoTrademark: 'Logo là nhãn hiệu của chủ sở hữu, chỉ dùng để nhận ra dịch vụ.',
  logoUsage: 'Dùng: stacktally logo list | stacktally logo add <nhà cung cấp> [--slug s] [--from simpleicons|thesvg] [--file f.svg]',
  srvHost: 'Sai địa chỉ máy chủ.',
  srvOrigin: 'Yêu cầu đến từ trang khác bị chặn.',
  srvHeader: 'Thiếu header x-stacktally.',
  srvSession: 'Phiên đã hết. Tải lại trang.',
  srvDataBroken: 'File dữ liệu bị hỏng.',
  srvNeedJson: 'Cần JSON.',
  srvBadJson: 'JSON không đọc được.',
  srvNeedOps: 'Thiếu danh sách ops.',
  srvNeedRev: 'Thiếu baseRev (số nguyên từ 0 trở lên): mỗi lần ghi phải nói rõ nó dựa trên lần lưu nào.',
  srvNoRoute: 'Không có đường này.',
  srvReadOnly: 'Chỉ đọc.',
  srvNotFound: 'Không tìm thấy.',
  srvError: 'Lỗi máy chủ: {msg}',
  srvTooBig: 'Dữ liệu gửi lên quá lớn.',
  stCorrupt: 'File dữ liệu bị hỏng ({msg}). Khôi phục bản gần nhất trong thư mục backups/.',
  stCorruptShort: 'File dữ liệu bị hỏng ({msg}).',
  stLocked: 'Đang có một lần ghi khác. Thử lại sau vài giây.',
  stLockFail: 'Không lấy được khóa ghi.',
  stInvalid: 'Dữ liệu không hợp lệ, không ghi: {list}',
  stConflict: 'Dữ liệu đã đổi sang lần lưu {rev}.',
  stLegacyRunning: 'Bản stacktally cũ vẫn đang chạy trên {dir}. Tắt nó trước, rồi chạy lại. Chưa đổi gì.',
  stLegacyBoth: 'Thư mục {dir} có cả data/acc.json lẫn data/stacktally.json. Chưa đổi gì. Giữ file bạn cần, dời file kia đi, rồi chạy lại.',
  stMigrated: 'Đã đổi tên data/acc.json thành data/stacktally.json (bản chép nằm trong backups/{name}).',
  svgUnreadable: 'Không đọc được file SVG.',
  svgTooBig: 'File SVG lớn hơn 100 KB.',
  svgNotSvg: 'Đây không phải file SVG (phải bắt đầu bằng <svg và kết thúc bằng </svg>).',
  svgDoctype: 'SVG có DOCTYPE hoặc ENTITY, không nhận.',
  svgPI: 'SVG có chỉ thị xử lý (<?...?>), không nhận.',
  svgScript: 'SVG có thẻ <script>, không nhận.',
  svgForeign: 'SVG có thẻ <foreignObject>, không nhận.',
  svgEmbed: 'SVG nhúng nội dung ngoài (iframe, object, embed, audio, video), không nhận.',
  svgEvent: 'SVG có thuộc tính sự kiện (onclick, onload...), không nhận.',
  svgJs: 'SVG có địa chỉ javascript:, không nhận.',
  svgHref: 'SVG trỏ ra ngoài bằng href hoặc xlink:href, không nhận.',
  svgAnimHref: 'SVG đổi href bằng hoạt ảnh, không nhận.',
  svgImport: 'SVG có @import, không nhận.',
  svgUrl: 'SVG gọi url(...) ra ngoài, không nhận.',
  logoBadSlug: 'Tên logo "{slug}" không dùng được: chỉ a-z, 0-9 và dấu "-", tối đa 64 ký tự. Đặt tên bằng --slug.',
  logoBadFrom: '--from chỉ nhận simpleicons hoặc thesvg.',
  logoBadColor: '--color phải dạng #rrggbb.',
  logoExists: 'Đã có {target}. Thêm --force để thay.',
  logoBadFile: 'File SVG phải là file thường, không quá 100 KB.',
  logoSiNone: 'Simple Icons không có "{slug}". Thử --slug <tên khác>, --from thesvg, hoặc --file <file.svg>.',
  logoSvgNone: 'theSVG không có "{slug}". Thử --slug <tên khác>, --from simpleicons, hoặc --file <file.svg>.',
  logoDownload: 'Tải {url}',
  logoDownloadColor: 'Tải {url} (lấy màu thương hiệu)',
  logoHost: 'Địa chỉ tải không nằm trong danh sách cho phép: {url}',
  logoRedirect: 'Máy chủ chuyển sang địa chỉ lạ: {url}',
  logoFetch: 'Tải {url} lỗi (mã {status}).',
  logoDlBig: 'File tải về quá lớn.',
  logoNotSvg: 'Đây không phải file SVG.',
  ccNoPrivate: 'Chưa đưa --private <thư mục dữ liệu thật>: chỉ dò key/token chung, chưa dò email, domain, 4 số thẻ của bạn.',
  ccBadPrivate: 'File dữ liệu đưa vào --private không phải JSON hợp lệ. Nội dung không được in ra.',
  ccNoData: 'Không thấy file dữ liệu trong {dir} (đã tìm data/stacktally.json và data/acc.json).',
  ccHit: '{loc}  {rule}',
  ccDone: '{files} file đã dò{priv}: {result}.',
  ccDonePriv: ', {n} từ riêng',
  ccHistoryDone: '{commits} commit và {blobs} phiên bản file đã dò{priv}: {result}.',
  ccClean: 'sạch',
  ccDirty: '{n} chỗ cần xử lý',
  ccNoGit: 'Đây không phải thư mục git: {dir}',
  ccRuleKey: 'khóa riêng',
  ccRuleApi: 'API key (kiểu OpenAI/Anthropic)',
  ccRuleGh: 'token GitHub',
  ccRuleAws: 'khóa AWS',
  ccRuleGoogle: 'API key Google',
  ccRuleInvisible: 'ký tự vô hình',
  ccRulePrivate: 'từ riêng của bạn',
  ccRuleCard: '4 số cuối thẻ',
  ccRuleMessage: 'nội dung commit',
};

export const MESSAGES = { en, vi };
export const LANGS = Object.keys(MESSAGES);
export const DEFAULT_LANG = 'en';

const norm = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

// Order: workspace setting, then STACKTALLY_LANG, then en. A value that is not en or vi is skipped.
export function pickLang(settingsLang, env = process.env) {
  for (const v of [settingsLang, env && env.STACKTALLY_LANG]) { const l = norm(v); if (LANGS.includes(l)) return l; }
  return DEFAULT_LANG;
}

const fill = (s, p) => String(s).replace(/\{(\w+)\}/g, (m, k) => (p && p[k] != null ? String(p[k]) : m));

// translator('vi')('noData', { dir }) -> string
export function translator(lang) {
  const table = MESSAGES[lang] || en;
  return (key, params) => fill(table[key] != null ? table[key] : en[key] != null ? en[key] : key, params);
}

// One place for money in CLI output. The core keeps every amount in VND; the style follows the language.
export function fmtVND(lang, n) {
  if (n == null || Number.isNaN(n)) return '—';
  const r = Math.round(n);
  return lang === 'vi' ? r.toLocaleString('vi-VN') + 'đ' : r.toLocaleString('en-US') + ' VND';
}
