# NLEM Explorer V2.0.0

Static application for searching the Thai National List of Essential Medicines. No database server required.

## Local use
```sh
python -m http.server 8000
```

## Update the dataset (review before publishing)
1. Save the official workbook in data/ and retain the previous commit or backup branch.
2. Install dependencies: `python -m pip install -r requirements.txt`.
3. Build in a feature branch: `python scripts/build_from_excel.py "data/source-media.php 2.xlsx"` (replace filename with the new workbook; use --dataset-version YYYY-MM-DD if the release date differs from the gazette date).
4. Inspect data/validation-report.json (added, removed, modified, unchanged, ambiguous identity rows). Investigate every ambiguous match; new IDs prevent accidental favorite reassignment. Confirm clinical source changes with the official publication.
5. Run `python scripts/build_from_excel.py "data/source-media.php 2.xlsx" --check` and `node --test tests/app.test.cjs`. Use the new filename for both commands and update the workflow path accordingly.
6. Commit workbook, JSON files and report together. Open PR, check CI and automated desktop/mobile Chromium smoke test, merge to main only when approved. GitHub Pages deploys main.

Dataset version identifies the data release, not the app release. Clinical source fields are retained after whitespace normalization. For new account/code definitions the builder intentionally fails closed until rules are reviewed. No automatic external downloads or edits to official data.

## Rollback
Pre-V2 snapshot: branch `backup/pre-v2-20261204`, commit `ff9735f6264eb95175a06243f6002d639ef38b91`. Revert the V2 merge commit using `git revert -m 1 <merge-commit>` (review subsequent commits), then push the revert to main. Verify GitHub Pages success; never force-push main. Keep the backup branch unchanged. Existing favorites retain legacy IDs for unchanged records.
