// transactions・mypage の API 呼び出しの送信先。
// 【暫定】正式 API（BE-02 / BE-03 / BE-04）への接続前のため、契約を再現したモック（mocks/marketplace-mock.ts）に送る。
// 正式 API 接続時は、各 api/ 関数の marketplaceRequest(...) を apiClient.<method>(..., { auth: true, signal }) に置き換え、
// actorUid（モック専用）の受け渡しを削除する。レスポンスの検証（parse-*.ts）はそのまま使える。
export { mockRequest as marketplaceRequest } from '../mocks/marketplace-mock'
export type { MockRequestOptions as MarketplaceRequestOptions } from '../mocks/marketplace-mock'
