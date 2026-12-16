[English](../README.md) | Tiếng Việt

<p align="center"><img src="../assets/brand/stacktally.svg" width="72" height="72" alt="stacktally"></p>

<h1 align="center">stacktally</h1>
<p align="center"><b>Biết trước khoản sắp trừ.</b> · <i>Know what renews.</i></p>
<p align="center">Một sản phẩm của <b>VINCLAIR</b></p>

<p align="center">
  <a href="https://github.com/vinclairvn/stacktally/actions/workflows/ci.yml"><img src="https://github.com/vinclairvn/stacktally/actions/workflows/ci.yml/badge.svg" alt="Trạng thái CI"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="Giấy phép MIT"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-brightgreen" alt="Node 22 trở lên">
</p>

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/today-dark.png"><img src="images/today.png" width="900" alt="Trang Hôm nay của stacktally trên dữ liệu mẫu bịa ra: khoản sắp trừ, hạn mức AI, tiền tháng này"></picture></p>

stacktally là sổ theo dõi mọi khoản bạn trả tiền định kỳ: gói phần mềm, gói AI, domain, hosting, hóa đơn hằng tháng, bảo hiểm, thẻ hội viên, khoản vay, và các thẻ đang bị trừ tiền. Dữ liệu nằm trong một thư mục trên máy bạn. Không có tài khoản, không có cloud. stacktally không gửi gì lên mạng, trừ khi bạn tự bật.

Giao diện web có tiếng Anh và tiếng Việt. Giao diện theo ngôn ngữ trình duyệt cho tới khi bạn chọn ở Cài đặt > Giao diện > Ngôn ngữ. Bạn chọn một loại tiền báo cáo (loại nào theo mã ISO cũng được), và đặt tỷ giá cho các cặp tiền cần quy đổi.

## Tính năng

- **Khoản nào sắp trừ**, trừ bao nhiêu, trừ vào thẻ nào, còn mấy ngày. Trang Hôm nay mở đầu bằng tổng các khoản sắp trừ. Hai cột tiền cho bạn thấy mỗi giá hai lần: "Giá gốc" (tiền nhà cung cấp tính) và "≈" quy ra loại tiền báo cáo của bạn.
- **Tháng này đã chi bao nhiêu**, cả tháng dự kiến bao nhiêu, mỗi tháng phải trả cố định bao nhiêu, tính theo loại tiền bạn chọn (USD, EUR, VND hoặc mã ISO khác).
- **Hạn mức AI**: với mỗi nhà cung cấp AI có số liệu sử dụng, bạn thấy đã dùng bao nhiêu phần trăm hạn mức tuần và khi nào hạn mức được làm mới.
- **Theo dõi đúng thứ bạn cần**: gói phần mềm, AI, domain, hóa đơn, bảo hiểm, thẻ hội viên, khoản vay, hoặc nhóm do bạn tự đặt tên. Tắt một nhóm thì trang và khối của nhóm đó biến khỏi giao diện, dữ liệu vẫn còn.
- **Bố cục của riêng bạn**: bấm "Sắp xếp trang", rồi bạn kéo các khối, ẩn khối nào không cần, và đặt mỗi khối rộng 1, 2 hoặc 3 cột. Trang nào cũng làm được.
- **Nên cắt gì**: gói không còn dự án nào dùng, domain không gắn website, gói vừa tăng giá.
- **Chỗ nào mất một thứ là hỏng nhiều thứ**: một email đăng nhập quá nhiều tài khoản, một thẻ trả gần hết các khoản, một tài khoản giữ cả lô domain.
- **Cài đặt lần đầu**: năm bước trên một thư mục dữ liệu còn trống; bạn bỏ qua được; dữ liệu mẫu nằm riêng, không lẫn vào dữ liệu của bạn.
- **Dòng lệnh cho script và AI agent**: lệnh nào cũng in được JSON, mỗi lần ghi đều được kiểm tra, sao lưu và ghi nhật ký.

## Cài đặt

stacktally chạy trên chính máy của bạn và mở trong trình duyệt ở địa chỉ `http://127.0.0.1:7979`. Chỉ máy bạn vào được địa chỉ này. Không cần tạo tài khoản, không cần gì khác trên mạng.

**1. Cài Node.js** (một lần). Tải ở [nodejs.org](https://nodejs.org), bản 22 trở lên, cài theo các lựa chọn có sẵn.

**2. Tải stacktally.** Ở trang này, bấm **Code** rồi **Download ZIP**. Giải nén vào một thư mục bạn giữ lâu dài, ví dụ `Documents\stacktally`. Nếu dùng git: `git clone https://github.com/vinclairvn/stacktally`.

**3. Mở app.** Trong thư mục đó, bấm đúp `start.cmd` (Windows). Trên macOS hay Linux, mở cửa sổ dòng lệnh rồi chạy `./start.sh`. Trình duyệt tự mở stacktally. Trong lúc app chạy có một cửa sổ nhỏ mở kèm: đóng cửa sổ đó là tắt stacktally, dữ liệu vẫn còn.

**Lần sau** chỉ cần làm lại bước 3. Muốn tắt app mà không cần trình duyệt thì bấm `stop.cmd` (hoặc chạy `./stop.sh`).

Dữ liệu nằm ở `%LOCALAPPDATA%\StackTally` (Windows) hoặc `~/.stacktally` (macOS, Linux), ngoài thư mục stacktally, nên bản stacktally mới hơn vẫn mở đúng dữ liệu cũ. Muốn để chỗ khác, thêm `--data <thư mục>`.

**Cách khác**
- Bản cố định: file zip ở [GitHub Releases](https://github.com/vinclairvn/stacktally/releases) có đúng các file trên, chỉ đổi khi bạn tải bản mới.
- Chạy bằng dòng lệnh, không cần giữ thư mục: `npx github:vinclairvn/stacktally` (thêm `demo` để xem thử bằng dữ liệu bịa). Cách này chạy từ một thư mục tạm, nên muốn nối Claude Code thì dùng một trong các cách ở trên.
- Muốn sửa code, xem [CONTRIBUTING](../.github/CONTRIBUTING.md).

## Dòng lệnh

Lệnh nào cũng có `--json`. Thông báo bằng tiếng Anh, trừ khi `settings.lang` hoặc `STACKTALLY_LANG` đặt là `vi`. Giao diện web cũng dùng `settings.lang` (không có thì theo ngôn ngữ trình duyệt), và bạn đổi được trong Cài đặt. Bản đầy đủ: [cli.md](cli.md) (tiếng Anh).

| Lệnh | Làm gì |
|---|---|
| `stacktally` / `open` | Chạy server trên máy và mở trình duyệt |
| `stacktally start [--port N] [--no-open]` | Chạy server, để cửa sổ này mở |
| `stacktally stop` / `status` / `doctor` | Tắt, xem trạng thái, kiểm tra cài đặt |
| `stacktally demo` | Tạo dữ liệu mẫu (bịa ra) trong thư mục riêng của bạn (`StackTally-demo`) và mở ra xem |
| `stacktally validate` | Kiểm tra toàn bộ dữ liệu |
| `stacktally apply ops.json [--dry]` | Ghi một lô thay đổi (có sao lưu, có nhật ký) |
| `stacktally find <chữ>` | Tìm bản ghi |
| `stacktally summary` | Tóm tắt: hạn mức AI, sắp trừ 30 ngày, tiền tháng này, rủi ro |
| `stacktally risks` | Chỗ nào đang dồn quá nhiều vào một nơi |
| `stacktally import-csv <mẫu> <file.csv>` | Nhập sao kê ngân hàng |
| `stacktally match` | Gợi ý khớp giao dịch ngân hàng với gói |
| `stacktally export <bảng>` | Xuất CSV (`ledger`, `subscriptions`, `domains`, `accounts`, `websites`) |
| `stacktally inbox` / `backups` | File đang chờ nhập / liệt kê bản sao lưu |
| `stacktally logo list` / `logo add <nhà cung cấp>` | Nhà cung cấp chưa có logo / tải một logo |

Khi chạy bằng npx, đặt lệnh sau tên gói: `npx github:vinclairvn/stacktally summary`.

## Dữ liệu và riêng tư

- Một thư mục giữ tất cả: `data/stacktally.json`, `backups/` (tự chép mỗi lần lưu; giữ 30 bản gần nhất, thêm mỗi ngày một bản trong 14 ngày và mỗi tuần một bản trong 8 tuần) và `imports/` (hóa đơn, sao kê bạn thả vào).
- Server chỉ lắng nghe ở `127.0.0.1` và kiểm tra từng yêu cầu.
- stacktally chặn lưu mật khẩu, API key, token, cookie, mã khôi phục, số thẻ đầy đủ, CVV và mã PIN. Chỉ giữ 4 số cuối và tháng hết hạn của thẻ. Có một ngoại lệ: địa chỉ ntfy hoặc webhook bạn nhập để nhận nhắc có thể chứa token bí mật. Địa chỉ này được lưu trong `data/stacktally.json` và trong mọi bản sao lưu tạo ra khi nó còn đó. Trang Cài đặt che địa chỉ này, và tệp xuất không có nó. Khi bạn khôi phục bản sao lưu hoặc thay toàn bộ dữ liệu, stacktally tắt nhắc và xóa địa chỉ này.
- Mặc định stacktally không dùng mạng. Chỉ nhắc qua ntfy, nhắc qua webhook, kiểm bản mới và lệnh `stacktally logo add` mới gửi đi, và chỉ khi bạn tự bật hoặc tự chạy. Mỗi việc gửi gì, gửi tới đâu: xem [What leaves your machine](../.github/SECURITY.md#what-leaves-your-machine) (tiếng Anh).

Đọc thêm ở [SECURITY](../.github/SECURITY.md) và [architecture.md](architecture.md) (tiếng Anh).

## Logo

Biểu tượng thương hiệu trong `assets/logos/` lấy từ [Simple Icons](https://github.com/simple-icons/simple-icons) (CC0 1.0) và [theSVG](https://github.com/glincker/thesvg) (Ideogram, Canva, Adobe, Slack, Disney+, Microsoft và vài hãng khác). Giấy phép của file vẽ chỉ áp cho file đó; logo vẫn thuộc về hãng. Phiên bản và nguồn nằm trong `assets/logos/sources.json`. Logo là nhãn hiệu của chủ sở hữu, chỉ dùng để nhận ra dịch vụ. Nhà cung cấp chưa có logo sẽ hiện ô chữ cái đầu tên.

Muốn thêm logo mà stacktally chưa có: `stacktally logo add "Tên nhà cung cấp"` tải logo một lần từ Simple Icons (hoặc theSVG với `--from thesvg`) vào `<thư mục dữ liệu>/logos/` rồi gắn cho nhà cung cấp đó. Xem [cli.md](cli.md#logos).

## Đóng góp

Dự án nhỏ có chủ đích: Node 22, không thư viện phụ thuộc, không bước build. Đọc [CONTRIBUTING](../.github/CONTRIBUTING.md) và [AGENTS.md](../AGENTS.md). Tài liệu (tiếng Anh): [architecture](architecture.md), [data-model](data-model.md), [cli](cli.md), [changelog](../CHANGELOG.md).

MIT © 2026 VINCLAIR. Font Nunito theo SIL Open Font License 1.1.

## Của VINCLAIR

stacktally là sản phẩm của VINCLAIR.

- Website: [vinclair.cloud](https://vinclair.cloud)
- Threads: [@vinclair.93](https://www.threads.net/@vinclair.93)
