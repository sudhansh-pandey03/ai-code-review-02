# Usage Metrics: resume ke liye real numbers

## Problem kya tha

Resume pe "X PRs reviewed, Y sec average latency" likhne ke liye app ko yeh numbers save karne chahiye. Pehle app sirf `pull_request` table mein har PR ki **latest** state rakhta tha. Har naye push (`synchronize`) pe same row overwrite ho jaati thi, isliye:

- Kitne reviews hue, yeh pata nahi chalta tha (ek PR pe 5 push = 5 reviews, lekin 1 row).
- Review mein kitna time laga, yeh kahin save nahi hota tha.
- Kitne reviews fail hue, iska record nahi tha.

## Kya badla (har change simple words mein)

### 1. Nayi table `review_run` (`prisma/schema.prisma` + migration)
Har review attempt ki **ek nayi row**. Overwrite nahi hoti, isliye count sahi aata hai.
Columns: `status` (queued / success / failed / skipped / rate_limited), `receivedAt` (webhook kab aaya), `finishedAt` (review kab post hua), `latencyMs`, `filesCount`, `chunkCount`, `errorMessage`.

**Interview line:** "Main ne metrics ko alag append-only table mein rakha, taaki business table (`pull_request`) overwrite ho tab bhi history na jaaye."

### 2. Webhook pe clock start (`features/github/server/webhook-handler.ts`)
Jaise hi GitHub ka webhook aata hai aur review allowed hai, `review_run` row banti hai (`receivedAt = now`). Uska `id` Inngest event mein `reviewRunId` ke saath bheja jaata hai.
Agar free plan ki limit khatam hai, to bhi row banti hai `rate_limited` status ke saath. Isse pata chalta hai kitne users limit tak pahunche (Pro plan ki demand ka proof).

### 3. Review khatam hone pe clock stop (`features/reviews/server/review-pr-function.ts`)
- Comment GitHub pe post hone ke baad: `success`, aur `latencyMs = finishedAt - receivedAt`.
- PR mein code diff nahi tha: `skipped`.
- Saare retries fail ho gaye (`onFailure`): `failed` + error message.

**Latency ka matlab:** user ne PR khola, aur AI comment aaya, uske beech ka total time. Isme Pinecone ka 10 second wait bhi shamil hai (vectors index hone ke liye), isliye honest number hai.

### 4. Metrics kabhi review ko nahi todte (`features/metrics/server/review-run.ts`)
`startReviewRun` aur `finishReviewRun` apni errors khud pakadte hain aur sirf log karte hain. Metrics ka DB write fail ho jaaye, tab bhi review post hoga.

**Interview line:** "Observability best-effort honi chahiye, core feature ko block nahi karna chahiye."

### 5. Stats API (`app/api/admin/stats/route.ts` + `features/metrics/server/get-stats.ts`)
`GET /api/admin/stats` saare numbers ek JSON mein deta hai. Sirf `ADMIN_STATS_TOKEN` wala hi dekh sakta hai. Token compare `timingSafeEqual` se hota hai (timing attack se bachav). Token set nahi hai to endpoint band rehta hai.
Saari queries `Promise.all` se ek saath chalti hain. p50/p95 latency Postgres ke `percentile_cont` se nikalti hai.

## Deploy kaise karein (ek baar)

1. Migration ab Vercel ka **production build khud chalata hai** (`scripts/migrate-on-vercel.mjs`), isliye local machine se Neon tak connection ki zarurat nahi. Vercel env mein `DIRECT_URL` daalo: Neon ka direct connection string (host mein `-pooler` nahi hota). Preview builds migration nahi chalate.
2. Token banao: `openssl rand -hex 32`
3. Vercel → Project → Settings → Environment Variables mein `ADMIN_STATS_TOKEN` daalo, phir redeploy.

## Numbers kaise dekhein: admin page (sabse aasaan)

Vercel env mein `ADMIN_EMAILS` daalo (wahi email jisse GitHub se login karte ho). Phir login karke kholo:

`https://<your-app>.vercel.app/dashboard/admin/stats`

Yahan saare numbers cards mein dikhte hain. Jinka email list mein nahi hai unhe 404 milta hai, isliye doston ko yeh page dikhega hi nahi (check server pe hota hai, `features/metrics/lib/admin.ts`).

## Numbers kaise padhein (API)

```bash
curl -s -H "Authorization: Bearer <ADMIN_STATS_TOKEN>" https://<your-app>.vercel.app/api/admin/stats
```

| Field | Matlab | Resume pe kaise likhein |
|---|---|---|
| `users.total` | GitHub se sign in kiye log | "N users" |
| `users.activeInstallations` | Jinhe kam se kam 1 AI review mila | "N active users" (sabse honest) |
| `reviews.total` | Successfully post hue AI reviews | "Reviewed N+ pull requests" |
| `reviews.reposReviewed` | Kitni alag repos pe review hua | "across N repositories" |
| `reviews.filesReviewed` | Review hui files ka total | "N+ files analysed" |
| `reviews.successRatePercent` | success / (success + failed) | "X% success rate" |
| `latencySeconds.p50` | Aadhe reviews isse jaldi aaye | "median review in X s" |
| `latencySeconds.p95` | 95% reviews isse jaldi aaye | "p95 under Y s" |
| `indexing.codeChunksIndexed` | Pinecone mein embed hue code chunks | "N+ code chunks indexed for RAG" |
| `reviews.blockedByFreeLimit` | Free limit se ruke reviews | Pro plan demand ka signal |

**Dhyan rahe:** purane reviews (is change se pehle wale) `review_run` mein nahi hain, counting deploy ke baad se shuru hoti hai. Jo number API de wahi likho. Interviewer "kaise measure kiya?" poochega, aur jawab yeh poora flow hai.
