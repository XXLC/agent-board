# Nguồn dữ liệu và quy tắc suy luận

[English](../DATA-SOURCES.md) | Tiếng Việt

Tài liệu này ghi từng nguồn, cách ghép các nguồn thành "lần giao việc" (run), và **mức tin cậy** của từng suy luận. Hầu hết cấu trúc dữ liệu ở đây không có lược đồ chính thức; chúng được suy ra từ khảo sát dữ liệu thật nên có thể đổi khi công cụ cập nhật. Số liệu minh họa đo ngày 07/11/2026.

## Khái niệm

Một **run** là một thanh trên dòng thời gian. Có bốn loại nguồn:

- `claude-tool`: lệnh `codex exec`, `agy --model ...`, `codewhale exec` (kể cả `codewhale.cmd`, alias `codew`) hoặc wrapper `node deepseek-exec.mjs` trong thông điệp assistant của Claude Code (lời giao việc), ghép với kết quả công cụ.
- `codex-rollout`: một tệp rollout Codex. `originator = codex_exec` là được giao việc; còn lại là phiên tương tác (hiển thị mờ, không tính vào số lần giao).
- `agy-db`: một hội thoại Antigravity (từ thư mục agy chuẩn hoặc thư mục phiên agy của Orca).
- `codewhale-session`: một tệp phiên Codewhale (`~/.codewhale/sessions/*.json`).

Ngoài ra làn Claude gồm các **đoạn hoạt động** (`claude-session`, không phải lần giao), và tiến trình đang chạy chưa ghép được bản ghi có nguồn `process`.

## Claude Code (`~/.claude/projects/*/*.jsonl`)

- Mỗi phiên được gộp thành các đoạn hoạt động, cắt khi im lặng quá 10 phút; có sự kiện trong 60 giây là đang chạy.
- Chỉ lệnh `Bash`/`PowerShell` trong thông điệp assistant được tính là lệnh giao việc. Bỏ bản sao ngữ cảnh (cùng bản ghi xuất hiện lại sau nén ngữ cảnh) và khử trùng theo mã công cụ.
- Model agy được phân làn theo hãng (quy tắc dùng chung ở `lib/parsers.mjs`): `claude-opus|sonnet|haiku-*` thành làn Opus; mọi id hợp lệ bắt đầu bằng `gemini-` (`gemini-[0-9a-z.-]+`, bỏ đuôi tệp như `.md`) thành làn Argon (kể cả Neon, Hydrogen, Carbon, Orchestrator hay tên mã mới chưa gặp). Lệnh kiểm tra "pong" vẫn được tính.
- Kết quả: ghép `tool_result` theo `tool_use_id`. Lệnh chạy nền chỉ trả "đang chạy nền" ngay; kết quả thật ghép bằng mã tác vụ hoặc mã công cụ trong thông báo hoàn tất. Thiếu thông báo thì dùng sự kiện cuối của phiên Claude, ghi rõ là **ước lượng** (`endEstimated: true`, `end` bị chặn tại bắt đầu cộng 60 phút, `endRaw` giữ mốc gốc).
- Quota được nhận diện bằng từ khóa trong kết quả (`quota`, `usage limit`, `rate limit`, `resource exhausted`, 429...), nên có thể nhận nhầm khi kết quả chỉ đang bàn về quota.

### Lời nhắc Codex trong lệnh

Lời nhắc thường đi qua stdin (đối số `-`), nên không nằm trong dòng lệnh. Bộ phân tích bỏ qua toán tử chuyển hướng và ống (`2>&1`, `*>`, `>`, `|`, `&&`...; lỗi cũ lấy `2>&1` thành lời nhắc `2`). Nguồn lời nhắc ghi ở `promptSource`: `lệnh`, `rollout`, `tệp` hoặc `không có`. Khi không còn nguồn nào, `prompt` là câu giải thích ("Lời nhắc truyền qua stdin từ tệp X"), không bao giờ là ký tự vô nghĩa.

## Codex (`~/.codex/sessions/**/rollout-*.jsonl`)

- Mỗi rollout là một run. `session_meta` cho `cwd`, `originator`; `turn_context` cho `model` và `effort`; `event_msg` cho `task_started`/`task_complete` hoặc tương đương.
- Lời nhắc là `response_item` vai `user` đầu tiên có `input_text` không phải khối ngữ cảnh/chỉ dẫn (bỏ phần bắt đầu bằng `<environment_context>`, `<user_instructions>`, `# AGENTS.md`...). Đây là nguồn tin cậy nhất và được ưu tiên.
- Các trường thời gian số trong khoảng 1 đến 10 tỷ được hiểu là giây Unix và đổi sang mili giây (một lỗi cũ hiểu nhầm đã gây 292 mốc kết thúc trước bắt đầu). Đây là quy ước suy ra từ dữ liệu.
- Phiên chưa có sự kiện hoàn tất và tệp sửa trong 90 giây là đang chạy.
- Ghép với lệnh Claude: cùng dự án (hoặc cùng phiên Claude), giờ bắt đầu lệch tối đa 120 giây, một đối một, cặp gần nhất trước. Giờ, model, effort ưu tiên rollout.
- `modelSource`: `rollout`, `lệnh` (`-m`) hoặc `chưa rõ`. Không đoán model; thẻ Codex có dòng "Cấu hình hiện tại" nhưng đó chỉ là mặc định lúc này.

## DeepSeek / Codewhale (`~/.codewhale/sessions/*.json`)

- Giao: lệnh `codewhale exec ...` (cũng `codewhale.cmd`, `codewhale.bat`, `codewhale-windows-*.exe`, đường dẫn đầy đủ, alias `codew`) trong bản ghi Claude Code, và wrapper `node deepseek-exec.mjs --cwd <thư mục> [--model M] --prompt|--prompt-file ...` (dự án từ `--cwd`; chỉ nhận khi `node` đứng ở đầu lệnh; khi quét tiến trình sống `lib/processes.mjs` bỏ qua wrapper và nhận tiến trình con `codewhale` như `codewhale.js`, script `codewhale` không đuôi, `codewhale.exe`, `codewhale-windows-*.exe` để một lần giao không bao giờ thành hai thanh đang chạy); bỏ qua `--help`, `--version`, lệnh con khác và chuỗi trích dẫn. Model lấy từ `--model`/`-m` hoặc `--set model=...`; không có thì `chưa rõ`, không đoán. Thư mục làm việc đến từ cờ toàn cục `-C`/`--workspace` đặt trước `exec` (đã thử thật) hoặc từ lệnh `cd` trước đó.
- Làm: mỗi tệp phiên là một run (`metadata.id`, `model`, `workspace`, `created_at`, `updated_at`, `cumulative_turn_secs`, `title`, `total_tokens`, kèm `journal.entries[].created_at`, `messages` và `usage` nếu có). Chỉ các lần `--auto` (có công cụ) hoặc tiếp tục phiên được lưu; `exec` thuần câu trả lời không lưu phiên.
- Hạn chế đã đo ngày 12/11/2026: mã lấy khoảng giờ từ mốc nhỏ nhất và lớn nhất trong `metadata.created_at`, `metadata.updated_at` và `journal.entries[].created_at` (nếu `metadata.cumulative_turn_secs` > 0 thì lùi thêm mốc bắt đầu theo `ended - cumulative_turn_secs`; chưa quan sát giá trị khác 0 nên ý nghĩa chưa được xác minh), nhưng trên dữ liệu thật đã đo `created_at` bằng `updated_at` nên phiên độc lập không có các mốc `journal.entries[].created_at` khác nhau sẽ có thời lượng là 0 (khi ghép với lệnh Claude thì khoảng giờ gộp cả hai nguồn); chưa có trạng thái cuối (`unknown`); `metadata.total_tokens` được giữ làm số liệu chỉ-tổng (`totalOnly`, thành phần vào/ra để 0 và giao diện chỉ hiện "Tổng"): phiên 2 tin nhắn ≈ 6 nghìn, phiên 41 tin nhắn ≈ 1,2 triệu nên nhiều khả năng cộng dồn qua các lượt gọi, nhưng chưa đối chiếu với hóa đơn nên coi là gần đúng. Token trong trường `usage` của đầu ra lệnh (nếu có) được đọc theo trường kiểu DeepSeek API (`prompt_cache_hit_tokens`, `prompt_cache_miss_tokens`, `output_tokens`, `reasoning_tokens`): chưa quan sát thật.
- Ghép phiên với lần giao: cùng dự án (từ `-C`/`--cwd`/`cd` hoặc thư mục làm việc của phiên) và cùng model, cửa sổ 120 giây quanh thời điểm lưu; riêng lần giao chạy nền (giờ kết thúc chỉ là lúc nhận thông báo, có thể muộn) chấp nhận phiên nằm trong khoảng chạy, xếp sau mọi ứng viên khớp trong cửa sổ. Phiên không ghép được (ví dụ do Argon hay Codex chạy, thư mục tạm) giữ nguyên "Không rõ dự án" hoặc dự án ngoài Claude theo thư mục làm việc.
- Tệp phiên chứa chuỗi giống khóa (diff, tệp đã đọc, khóa giả trong test) KHÔNG bị bỏ: bảng chỉ lấy siêu dữ liệu và lời nhắc đã qua `redact()`.
- Trạng thái hết số dư: `HTTP 402`/`status code: 402`/`insufficient balance` và `429` được tính là `quota`; số 402 trần trong đầu ra không tính (đã gây phân loại nhầm ba lần chạy Codex khi thử).

## Antigravity / agy (`~/.gemini/antigravity-cli/conversations/*.db`)

Mỗi tệp `.db` là SQLite thường (không mã hóa) với blob protobuf không có lược đồ. Cách đọc và độ tin cậy:

- **Model**: đọc theo cấu trúc trường độ dài hợp lệ (`wire = 2`) trong `gen_metadata.data` (duyệt từ hàng mới nhất `ORDER BY idx DESC`), dự phòng từ `steps.metadata`:
  - Trong `gen_metadata.data` của Antigravity (khảo sát ngày 01/12/2026 trên 1.041 hội thoại có `gen_metadata`), các hàng cũ (`0 .. N-2`) đã được nén chỉ giữ trường 1 (`chat_model`), trong đó `1.19` là tên model phía API (với Gemini thường bỏ hậu tố mức suy luận như `gemini-4-neon`, `gemini-4-carbon`, `gemini-4-hydrogen`; với Claude giữ đủ như `claude-sonnet-5-5-high`). Hàng mới nhất (`N-1`) chưa nén còn giữ trường 3 (cấu hình thực thi): trường con **`3.28`** chứa đúng mã model yêu cầu kèm mức suy luận (`1.041/1.041` hội thoại), còn trường con **`3.13`** (`3.13.39.10.1...`, đứng trước `3.28` theo thứ tự số trường protobuf) chứa bảng cấu hình định tuyến/phân tầng nội bộ bắt đầu bằng chuỗi `gemini-3.5-flash-lite` (`944/1.041` hội thoại), và `1.1`/`1.2` chứa lời nhắc hệ thống cùng lịch sử hội thoại (có nhắc tên MCP như `gemini-bridge` hoặc tên model trong văn bản).
  - Vì vậy `extractModel` đọc trọn vẹn chuỗi trường protobuf (chỉ nhận chuỗi toàn bộ là id model hợp lệ, không quét con chuỗi văn bản thô) theo thứ tự ưu tiên: `3.28` (đủ hậu tố mức suy luận) → `1.19` hoặc `1.9` (bỏ qua `1.1`, `1.2`, `3.13`) → trường chuỗi trực tiếp ở mức đầu (dự phòng cho `steps.metadata`). Không loại cứng `flash-lite`: nếu người dùng thật sự chạy `gemini-3.5-flash-lite` hoặc `gemini-3.8-flash-*`, chính `3.28` và `1.19` mang giá trị đó nên vẫn giữ nguyên.
  - **Độ tin cậy và điều chưa kiểm chứng**: độ tin cậy cao trên phiên bản agy hiện hành (`1.041/1.041` hội thoại có `gen_metadata` đều có `3.28`, số cặp ghép với `claude-tool` tăng từ `80` lên `627`); tuy nhiên số hiệu trường `3.28` và `1.19` là **suy luận từ khảo sát dữ liệu thật** không có tệp `.proto` chính thức, nên có thể đổi nếu agy thay đổi lược đồ lưu trữ, và hội thoại đổi model giữa chừng (quan sát `1/1.041` hội thoại) sẽ mang model của lượt mới nhất.
- **Mốc giờ**: chỉ lấy ở **trường đầu** của `steps.metadata` (tag `0x0a`, trong đó tag `0x08` là giây, có thể kèm tag `0x10` nano giây). Chỉ nhận epoch 1,7 đến 1,9 tỷ giây, không vượt `max(mtime .db, mtime .db-wal) + 60 giây`, rồi loại mốc cách trung vị hơn 3 ngày, mới lấy nhỏ nhất và lớn nhất. Còn mốc nào thì mới có run; không mượn mtime hay đoán. Quét byte sâu từng được thử và bỏ vì nhặt nhầm số ngẫu nhiên (kết thúc ở năm 2027). Độ tin cậy trung bình: khớp toàn bộ mẫu khảo sát, độ phân giải một giây, kết thúc là mốc bước cuối chứ chưa chứng minh là lúc tiến trình thoát. Lọc trung vị có thể bỏ lần tiếp tục thật cách xa hơn 3 ngày (đánh đổi bảo thủ).
- **Lời nhắc**: bước loại 14 đầu tiên, lần theo trường protobuf có độ dài hợp lệ và UTF-8 hợp lệ, ưu tiên chuỗi dài nhất có chữ và khoảng trắng; để trống nếu có nhiều ứng viên gần bằng nhau. Loại 14 là giả thiết. Trong 150 cặp có lời nhắc ở cả hai nguồn, 90 cặp khớp hoàn toàn sau che và cắt.
- **Thư mục làm việc**: cột `trajectory_metadata_blob.data` chứa đường dẫn thư mục làm việc (có thể kèm byte thẻ protobuf ở cuối); chọn theo tần suất, độ dài và thứ tự. Dùng để xác định dự án.
- **Trạng thái**: mã bước cuối 3 xuất hiện với cả thành công, lỗi và hết quota (đối chiếu 212 cặp: 149 thành công, 4 lỗi, 15 quota, 41 chưa rõ), nên **không thể** coi 3 là thành công. Hội thoại đứng riêng (không ghép được) giữ `unknown`. Mã 3 chỉ là dấu hiệu bước đã kết thúc; mã khác và `.db`/`.db-wal` mới hơn 90 giây là tín hiệu đang chạy có tính suy đoán.
- Ghép với lệnh Claude: cùng làn, model giống hoàn toàn, giờ bắt đầu lệch tối đa 120 giây, cặp gần nhất trước, một đối một. Thanh ghép dùng giờ, model, token từ DB và giữ trạng thái, lời nhắc, dự án, loại việc từ lần giao trong bản ghi Claude Code. Trạng thái đó chỉ phản ánh kết quả lệnh giao mà Claude Code ghi nhận (thành công, lỗi, hết quota, chưa rõ), không chứng minh nội dung công việc đạt; lần giao chạy nền báo mã thoát 0 vẫn được tính thành công. Thanh độc lập ghi "Hội thoại agy, không rõ nguồn giao".

Chỉ chọn các cột `trajectory_meta.trajectory_id`, `gen_metadata.data`, `steps.idx/step_type/status/metadata/step_payload` và `trajectory_metadata_blob.data`. Cache trong bộ nhớ chỉ giữ đường dẫn, kích thước, mtime, cờ lỗi và các trường rút gọn (mã phiên, model, mốc giờ, mã trạng thái, thư mục làm việc, số token, lời nhắc đã che tối đa 200 ký tự).

### Hội thoại agy của Orca (`%APPDATA%\orca\agy-sessions\<phiên>\conversations\*.db`)

- **Phạm vi và quyền chỉ đọc**: bên cạnh `~/.gemini/antigravity-cli/conversations/*.db`, `AgySource` quét thêm một gốc phụ suy ra từ biến môi trường `APPDATA` (`%APPDATA%\orca\agy-sessions`), đúng một cấp thư mục phiên (`<phiên>\conversations\*.db`), mở mọi tệp `.db` bằng `readOnly: true`. Khi thiếu biến `APPDATA` hoặc không có thư mục Orca, nguồn phụ bị bỏ qua êm, không tăng `statistics.errors` và không ảnh hưởng cache của gốc agy chuẩn.
- **Lược đồ và độ tin cậy**: đã kiểm trực tiếp ngày 21/12/2026 trên 5 tệp `.db` thật (**mức tin cậy: thấy trực tiếp**). Cả 5 tệp có lược đồ SQLite y hệt agy chuẩn (`trajectory_meta`, `trajectory_metadata_blob`, `gen_metadata`, `steps`), nên dùng chung trọn vẹn đường ống phân tích, bộ lọc `obsolete|legacy`, nhóm luồng phụ và cách trích làn/model/token.
- **Khử trùng**: cache trong bộ nhớ dùng khóa theo đường dẫn tệp đầy đủ; nếu cùng một mã hội thoại (`trajectory_id`) xuất hiện ở cả thư mục chuẩn và thư mục của Orca thì chỉ giữ một run (ưu tiên bản có mtime mới hơn).
- **Các agent khác chạy trong Orca**: phiên Claude Code, Codex và Codewhale chạy trong Orca vẫn ghi bản ghi và tệp phiên vào vị trí mặc định (`~/.claude`, `~/.codex`, `~/.codewhale`). Riêng với Codex và Codewhale chạy trong Orca, hành vi này hiện mới là **suy luận** (chưa quan sát trực tiếp trên máy thử).
- **Những thứ trong thư mục Orca board KHÔNG đọc**: loại trừ tuyệt đối `conversation_summaries.db`, tệp không phải `.db`, thư mục lồng sâu hơn một cấp phiên và mọi tệp/thư mục khác dưới thư mục Orca—cụ thể là `agent-session-domain.db`, `orchestration.db`, `ai-vault`, `*.enc`, `*.key`, `*.token`, `*.sealed`, `terminal-history`, `orca-devices.json`, `orca-e2ee-keypair.json`, `brain\` và `annotations\`.

## Dự án

"Dự án" là **thư mục project của Claude Code** (`~/.claude/projects/<slug>`), không phải `cwd` của từng lệnh. Tên slug là cwd lúc khởi chạy với mọi ký tự không phải chữ hoặc số đổi thành `-`. Vì thế gốc project suy ra bằng cách chọn cwd đã quan sát có slug khớp đúng tên thư mục; không có thì dùng cwd là tiền tố của mọi cwd còn lại. (Cách "tiền tố chung" một mình thất bại ở các project lớn vì cwd trong bản ghi lang thang.)

- Lệnh giao và đoạn hoạt động Claude thuộc slug chứa tệp phiên. Lệnh đã ghép rollout, hội thoại agy hoặc phiên Codewhale giữ project của Claude.
- Rollout Codex độc lập: nếu cwd là scratchpad `...\Temp\claude\<hash>\<mã phiên>\scratchpad` thì lấy project của phiên Claude có mã đó; ngược lại khớp tiền tố dài nhất với gốc project đã biết.
- Hội thoại agy độc lập: dùng thư mục làm việc trong metadata, khớp tương tự.
- Phiên Codewhale độc lập: dùng `metadata.workspace` trong tệp phiên; nếu nằm ở scratchpad của phiên Claude thì lấy project của phiên đó, ngược lại khớp tiền tố dài nhất với gốc project đã biết.
- Thư mục thật không thuộc project Claude nào thành dự án riêng, nhãn kèm "(ngoài Claude)" (`outsideClaude`).
- Còn lại là "Không rõ dự án", luôn kèm `unknownReason` (ví dụ "agy: hội thoại không có thư mục làm việc đọc được", "DeepSeek: phiên không có thư mục làm việc", "DeepSeek: chạy ở thư mục tạm không rõ phiên Claude", "Codex: chạy ở thư mục tạm không rõ phiên Claude", "cwd không khớp thư mục nào").
- Nhãn lấy tên thư mục cuối; trùng thì thêm tên thư mục cha, vẫn trùng thì thêm slug.

Mỗi run và mỗi làn có `projectKey`, `projectLabel`, `projectPath`. Khi agy ghép với lệnh Claude, thư mục làm việc của agy khớp dự án của lệnh ở 161 trên 214 cặp, 17 là thư mục tạm mang slug đúng dự án, 34 làm việc ở thư mục của dự án khác, 2 không đối chiếu được.

**34 trường hợp làm việc ở dự án khác là giao việc chéo dự án, không phải ghép nhầm** (người dùng xác nhận ngày 08/11/2026: một phiên Claude ở dự án này giao agy làm việc ở thư mục của dự án khác). Vì vậy `projectKey` của một lần giao luôn là dự án của **phiên Claude giao việc**, còn thư mục làm việc của agy (`workspace`) cho biết việc thực sự diễn ra ở đâu; hai giá trị khác nhau là bình thường, đừng "sửa" cho khớp và đừng coi sự khác biệt là dấu hiệu ghép sai. Điều này cũng có nghĩa không thể dùng độ khớp giữa hai thư mục để kiểm tra chất lượng ghép lệnh với hội thoại; kiểm chất lượng ghép bằng model, giờ bắt đầu và lời nhắc (90 trên 150 cặp có lời nhắc ở cả hai nguồn khớp hoàn toàn sau che và cắt).

### Gộp worktree Orca

Khi agent chạy trong một worktree Orca ở `<home>/orca/workspaces/<repo>/<worktree>` (ví dụ `<home>/orca/workspaces/DuAnA/nhanh-1`), `lib/worktrees.mjs` phân giải worktree về repo gốc để slug Claude Code, phiên Codex/agy/Codewhale độc lập và phép kiểm giao chéo cùng gom về `projectKey` của repo gốc, trong khi vẫn giữ nguyên `workspace`/cwd thực thi gốc trên run.

- **Phạm vi kích hoạt**: chỉ chạy khi đường dẫn nằm dưới `<home>/orca/workspaces/` (so không phân biệt hoa thường, chuẩn hóa `\` và `/`). Đường dẫn ngoài gốc này không bị đụng tới và tệp `.git` của chúng không bao giờ bị đọc.
- **Worktree còn trên đĩa (đọc `.git` theo danh sách cho phép)**: chỉ đọc đúng tệp `.git` ở thư mục worktree (tối đa 2 cấp dưới `<home>/orca/workspaces/`), áp dụng đúng cơ chế an toàn của `lib/prompt-files.mjs`: chỉ tệp thường (không phải thư mục hay liên kết), `lstat` từng thành phần đường dẫn, `O_NOFOLLOW`, so `ino` và `dev` trước và sau khi mở, giới hạn 4.096 byte. Chỉ lấy dòng đầu dạng `gitdir: <đường dẫn>`; nếu khớp `.../.git/worktrees/<tên>` (phân giải đường dẫn tương đối theo thư mục worktree và từ chối đích nằm trong chính worktree) thì gốc repo chính là thư mục cha của `.git` (xử lý thuần chuỗi, không mở thêm tệp).
- **Dự phòng khi worktree đã bị xóa**: khi thư mục worktree không còn trên đĩa, dự phòng theo đoạn `<repo>` trong `<home>/orca/workspaces/<repo>/<worktree>` và chỉ gộp khi tên thư mục cuối (`basename`) của **đúng một** project Claude đã biết khớp `<repo>` (không phân biệt hoa thường). Nếu 0 hoặc từ 2 project trở lên cùng tên lá thì giữ hành vi cũ, không đoán.
- **Bộ đệm**: chỉ lưu đệm trong phạm vi một lượt dựng kết quả (không giữ trạng thái stat/đọc tệp qua các lượt quét), tránh đọc lặp `.git` và không phát sinh chi phí với đường dẫn ngoài Orca.
- **Điều chưa kiểm chứng**: trên máy thử (kiểm ngày 21/12/2026), `<home>/orca/workspaces/` hiện chỉ có `.orca-preparing` và chưa có worktree nào đang tồn tại, nên cấu trúc thật của một worktree Orca sống **chưa được kiểm chứng** trên dữ liệu thật; mọi kiểm thử hiện dùng dữ liệu tổng hợp (như `DuAnA/nhanh-1`) theo quy ước tệp trỏ `.git` chuẩn của Git worktree. Tương tự, việc Codex và Codewhale chạy trong Orca luôn ghi cwd worktree vào `~/.codex` và `~/.codewhale` hiện mới là **suy luận**, chưa quan sát trên lượt chạy thật.

## Giao chéo dự án

Giao chéo dự án là khi phiên Claude ở dự án A giao agy, Codex hoặc Codewhale (DeepSeek) làm việc ở thư mục của dự án B. Giao diện thể hiện rõ điều này (xem [GIAO-DIEN.md](GIAO-DIEN.md)).

- **Thư mục thực thi** của một run: `workspace` của hội thoại agy; `workspace` (dự phòng `project`) của phiên Codewhale; `cwd` của rollout Codex; với lệnh `claude-tool` chưa ghép thì thư mục đích do bộ phân tích lệnh trích ra (ví dụ `-C`, `--cd`, `--workspace`, `-w`, `--cwd` hoặc lệnh `cd` trước đó với DeepSeek), chỉ khi nó khác cwd của phiên Claude.
- Thư mục thực thi được giải thành dự án bằng đúng hàm xác định dự án ở trên (không có logic suy dự án song song), gồm cả quy tắc gộp worktree Orca—nên lần giao giữa repo gốc và worktree Orca của chính nó cùng giải về một dự án và không bị đánh dấu `crossProject: true`, còn giao sang repo khác vẫn tính là giao chéo.
- `crossProject` là true khi **cả hai** dự án (của lần giao và của thư mục thực thi) đều đã biết và khác nhau. Không tính là chéo: thư mục tạm hoặc scratchpad của phiên, `~/.claude`, dự án không rõ, phiên tương tác Codex và đoạn hoạt động Claude. Run mà dự án được suy ra từ chính thư mục thực thi (agy, Codex hoặc Codewhale độc lập) thì hai khóa trùng nên không chéo.
- Chỉ khi `crossProject` là true run mới có `workProjectKey`, `workProjectLabel`, `workProjectPath`, `workProjectOutsideClaude`. Các trường này được tính ở lớp xuất (`runs()`, `state()`), không nằm trong dữ liệu quét nên không đổi hash kiểm hồi quy. `scan.statistics.crossProjects` có `{count, total}` với `total` là số lần giao đủ thông tin để xét.
- Số liệu mẫu ngày 08/11/2026: 112 trên 663 lần giao đủ thông tin là chéo (Codex 77, làn Gemini 29, làn Antigravity Claude 6 (tên cũ lúc đó: Gemini Argon, Antigravity Opus); theo nguồn: rollout Codex 67, hội thoại agy 35, lệnh có `-C` 10). Trong đó 34 hội thoại agy đã ghép với lệnh Claude khớp đúng 34 trường hợp được người dùng xác nhận là giao chéo.

## Bộ đếm thời gian và token

Mỗi run trong `/api/runs` có `tokens` (`{ input, cacheRead, cacheWrite, output, reasoning, total }` với `total = input + cacheRead + cacheWrite + output`, trừ trường hợp `totalOnly: true` của phiên Codewhale chỉ có tổng gộp thì các thành phần để `0` và `total` giữ tổng đó; `reasoning` nằm trong `output` nên không cộng lần hai) và `tokenSource` (`'claude' | 'codex' | 'agy' | 'codewhale' | null`). Khi nguồn chưa có số liệu hợp lệ thì `tokens: null`, `tokenSource: null` (khác với đối tượng có `total: 0`).

- **Claude Code (`tokenSource: 'claude'`)**: lấy `message.usage` từ bản ghi `assistant` (`input_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, `output_tokens`; `reasoning = 0`). Khử trùng theo `message.id` (khóa `m:<message.id>`, dự phòng `u:<uuid>` khi thiếu `message.id`), lấy giá trị lớn nhất (`max`) từng trường giữa các bản ghi cùng khóa, kể cả khi đọc nối thêm hoặc hợp hai đoạn hoạt động (`mergeActivityUsage`). Token chỉ tính trên đoạn hoạt động (`claude-session`), không gán vào lệnh giao việc `claude-tool`.
- **Codex (`tokenSource: 'codex'`)**: đọc `event_msg` loại `token_count` (`payload.info.total_token_usage`) hoặc `token_usage_record` (`payload.thread_token_usage`), lấy bản ghi hợp lệ **cuối cùng** trong rollout (không cộng dồn các sự kiện, không suy từ `turn_token_usage` hay `total_tokens` rời). Chuẩn hóa: `cacheRead = cached_input_tokens`, `input = max(0, input_tokens - cached_input_tokens)`, `cacheWrite = 0`, `output = output_tokens`, `reasoning = reasoning_output_tokens`, `total = input + cacheRead + output`. Khi ghép với lệnh Claude, run ghép nhận `tokens` và `tokenSource: 'codex'` từ rollout.
- **Antigravity / agy (`tokenSource: 'agy'`)**:
  - Giải mã protobuf trong `gen_metadata.data` (chỉ đọc DB với `readOnly: true`) theo cấu trúc tham khảo từ nguồn mở MIT `agentsview` nhưng tự cài đặt lại trong `lib/agy.mjs` (`extractGenerationTokens`, `readUsage`).
  - Đường chuẩn: trường 1 (`chat_model`, wire 2) → trường 4 (`usage`, wire 2); dự phòng duyệt đệ quy các trường wire 2 (độ sâu tối đa `MAX_DEPTH = 6`, tối đa `MAX_FIELDS = 4000` trường).
  - Trong message `usage`, các trường 1..5 phải có kiểu varint (`wire = 0`): trường 1 là mã `model` bắt buộc thuộc `[1000, 5000)`; trường 2 là `input` (chưa cache, bắt buộc); trường 3 là `output` (gồm cả thinking, bắt buộc); trường 4 (`cacheWrite` trong cấu trúc protobuf) được kiểm tra kiểu và trần nhưng không lưu vào kết quả (`cacheWrite = 0`); trường 5 là `cacheRead` (tùy chọn, mặc định `0`). Mọi trường 2..5 và cả tổng `input + output` đều có trần `2.000.000` (`TOKEN_LIMIT`, giúp loại bỏ khối giả kiểu nano giây).
  - Cộng dồn qua các hàng `gen_metadata` hợp lệ trong hội thoại (`addAgyUsage`, giữ `cacheWrite = 0`, `reasoning = 0`, `total = input + cacheRead + output`); khi ghép với lệnh Claude (`mergeAgy`), run ghép nhận `tokens` và `tokenSource: 'agy'` từ DB.
  - **Kiểm độc lập và độ tin cậy**: đối chiếu bằng bộ giải mã Python riêng trên dữ liệu thật cho **381/381** hội thoại khớp API, **99,2%** hàng `gen_metadata` giải mã được, **98,82%** cặp thế hệ kề nhau có ngữ cảnh (`input + cacheRead`) không giảm. Tuy nhiên vẫn **chưa có sự thật gốc** chính thức từ agy.
- **DeepSeek / Codewhale (`tokenSource: 'codewhale'`)**: ưu tiên chuẩn hóa khối `usage` (`codewhaleTokens` ở `lib/tokens.mjs`: `prompt_cache_hit_tokens`/`cached_input_tokens` → `cacheRead`, `prompt_cache_write_tokens`/`cache_creation_input_tokens` → `cacheWrite`, `prompt_cache_miss_tokens` hoặc `max(0, input_tokens - cacheRead)` → `input`, `output_tokens` → `output`, `reasoning_tokens`/`reasoning_output_tokens` → `reasoning`) từ tệp phiên (`data.usage`/`metadata.usage`/`metadata`) hoặc từ đầu ra lệnh `claude-tool` (`extractCodewhaleOutput`, chưa quan sát thật); nếu tệp phiên không có `usage` chi tiết mà có `metadata.total_tokens > 0` thì giữ `{ input: 0, cacheRead: 0, cacheWrite: 0, output: 0, reasoning: 0, total: metadata.total_tokens, totalOnly: true }` (chưa đối chiếu với hóa đơn DeepSeek). Khi ghép phiên với lệnh Claude (`mergeCodewhale`), ưu tiên `tokens` của tệp phiên rồi mới tới đầu ra lệnh.

Trên từng làn của `/api/state` (`laneTokenMetrics` trong `lib/tokens.mjs`):

- `tokens24h`: `{ input, cacheRead, cacheWrite, output, reasoning, total, runsWithTokens, runsTotal }` tính cho các run của làn bắt đầu trong 24 giờ qua (`now - 86_400_000 <= start <= now`), với `runsWithTokens` là số run có `tokens !== null` (kèm `totalOnly: true` nếu mọi run có số liệu đều chỉ có tổng, hoặc `unsplit` nếu trộn cả hai loại).
- `busyMs24h`: tổng thời gian bận (ms) trong cửa sổ 24 giờ qua sau khi hợp các khoảng chồng nhau hoặc liền kề và cắt tại `[now - 86_400_000, now]`.
- `tokensRunning`: tổng `tokens.total` của mọi run đang chạy (`running: true`) trên làn đó, không phụ thuộc giờ bắt đầu.

## Model và làn

Làn gắn với hãng, model là sự thật. Làn "Gemini" nhận mọi model `gemini-*` (gồm Flash, Pro, Argon, Carbon, Neon, Hydrogen, Orchestrator và mọi tên mã mới); làn "Antigravity Claude" nhận mọi model `claude-*` (Opus, Sonnet, Haiku). `modelLabel(id)` đổi id thô thành tên đọc được theo quy tắc tổng quát: Flash và Pro giữ phiên bản (`Gemini 3.8 Flash`, `Gemini 3.5 Flash Lite`, `Gemini 3 Pro`); các tên mã khác dạng `gemini-<phiên bản>-<tên mã>[-lite|-tiered]-<effort>` hiện `Gemini <Tên mã viết hoa đầu>` (`Gemini Neon`, `Gemini Hydrogen`, `Gemini Hydrogen Tiered`, `Gemini Carbon`, `Gemini Argon`, hoặc tên mã mới như `Gemini Xenon`); họ `gemini-pro-orchestrator[-<biến thể>]` hiện `Gemini Orchestrator (Carbon|Neon|Argon)`. Id Codex (`gpt-*`) và id lạ giữ nguyên, rỗng là "Chưa rõ model". Hậu tố `-low|-medium|-high|-xhigh` là mức suy luận. Model của hãng khác làn (ví dụ Claude, `gpt-oss`, DeepSeek ở làn Gemini; Gemini, `gpt-oss`, DeepSeek ở làn Antigravity Claude) được đánh dấu `offLabel`; cùng hãng khác họ thì không. Danh mục tên mã Gemini đã biết (`KNOWN_GEMINI_FAMILIES`: `neon`, `carbon`, `argon`, `hydrogen`, `flash`, `pro`, `orchestrator`) chỉ dùng để đánh dấu model mới (`model mới (chưa có trong danh mục)`), không dùng để lọc.

## Giới hạn

- Lệnh xây động bằng biến, script ngoài hoặc shell phức tạp có thể không phân tích được; model ngoài các họ đã hỗ trợ bị bỏ qua.
- Không biết kết quả của các lần chỉ có tiến trình hoặc chỉ có mã trạng thái DB.
- Nhiều phiên tương tác Codex trong một rollout vẫn là một thanh.
- Che mẫu nhạy cảm là biện pháp đơn giản, không phải bộ phân loại bí mật hoàn chỉnh.
