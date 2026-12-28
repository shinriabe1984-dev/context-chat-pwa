# Gemini_Context_Bridge に高速返信と GPT を追加する

既存のコード.gs と同じプロジェクトで使う差分です。元の doPost、認証、日次トリガー、Driveのファイルは維持します。旧ZIPの手順とは併用しないでください。作業前にGASの現行版と端末のJSONを控えてください。

## 1　高速チャットを有効にする

1. Apps Script で新規スクリプト FastChat を作成し、[FastChat.gs](FastChat.gs) の中身を貼り付けます。以前の試験版を入れた場合はそのファイルを置き換え、legacyDoPost を doPost に戻してください。プロジェクト内の doPost は1つだけです。
2. 元の doPost の認証後、switch (action) 内の `case 'chat':` の直前に次の2行を追加します。

```js
case 'fastChatV1':
  return jsonResponse_(handleFastChat_(cfg, body));
```

3. Gemini は既存のモデル、APIバージョン、APIキー、システム指示を使います。GPT も使う場合だけ、GAS のスクリプトプロパティに OPENAI_API_KEY と OPENAI_MODEL（Responses API 対応のモデルID）を追加します。キーをGitHubや端末に保存しないでください。GPT は API の利用料金が発生します。

## 2　同期後の集計を省く

元の handleSyncLogs_ 内だけで、次の行を2か所変更します。末尾のカンマがある場合は残してください。従来のクライアントは従来どおり件数を受け取ります。

変更前

```js
pendingSummaryCount: countPendingSummaryMessages_(cfg)
```

変更後

```js
pendingSummaryCount: body.includePendingCount === false ? null : countPendingSummaryMessages_(cfg)
```

この変更は任意です。返信後の同期負荷を下げます。ping の集計や日次要約には変更を加えません。ログの重複判定は従来どおり日付とメッセージID単位です。

## 3　反映と動作確認

1. GASの「デプロイを管理」から既存のWebアプリを編集し、新バージョンをデプロイします。URLとアクセス権を維持します。まず既存画面で接続テストを行います。
2. GitHub Pages 側の docs 4ファイルをまとめて反映し、アプリを開き直します。サイトデータの消去は不要です。
3. 起動時は「Gemini（従来）」です。「Gemini（高速）」を選んで試してください。両方ともログは返信後に同期します。高速版だけが端末のコンテキストを活用します。GPTへの自動切替はありません。

## 計測と注意点

- 同じ長さの質問を新規会話で各モード3回ずつ試します。「全体」は送信処理開始後から応答受信まで、「AI」はGAS内のAI呼び出し時間（内部の再試行などを含む）です。全体には端末への最初の保存と最後の描画は含みません。差にはGAS起動・通信・コンテキスト取得が含まれます。AI側が長ければモデル、履歴数、コンテキスト上限を比較します。
- 高速側は端末のキャッシュを最大30分再利用します。初回・期限切れ・接続先変更時は取得を待ち、取得失敗時は質問送信を中止します。Drive側の更新直後は設定で「最新コンテキストを取得」。Context OFFでも直近の会話履歴は送られます。起動時のキャッシュ更新は従来通り別途走る場合があります。
- 同じ会話の履歴は選択先のAIにも送られます。GPT回答もDrive同期・既存のGemini要約の対象です。機密情報は送信先を確認してください。
- 返信後約1.2秒で自動同期を試みます。Wi-Fi限定・自動同期OFFは維持。途中終了や失敗時は次の起動、復帰、手動同期で再試行します。日付変更前は未同期がないことを確認。同期後に日別md、raw JSONL、sync_state、要約後のマスターを確認してください。
- 切り戻しは先に docs の4ファイルを復元し、次にGASを元のバージョンへ戻します。
- 模擬テストはリポジトリ直下から node tests/chat.cjs を実行（Node.js、PlaywrightとChromiumが必要）。APIと同期は模擬応答。実機・実API・本番Drive・サービスワーカー更新は未検証です。
