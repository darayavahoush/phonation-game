"""Download consented teacher-labeled Indian mic clips from Azure Blob Storage
and run batch fine-tuning via training/finetune.py.

Usage:
  python training/sync_and_retrain.py --account manasconsultdata5648 --rg manas-consult-rg
  python training/sync_and_retrain.py --sync-only   # just download & inspect extra_real.csv
"""
import argparse, csv, json, os, subprocess

ROOT = os.path.dirname(os.path.abspath(__file__))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--account', default='manasconsultdata5648')
    ap.add_argument('--rg', default='manas-consult-rg')
    ap.add_argument('--container', default='phonation-retrain')
    ap.add_argument('--out-dir', default=os.path.join(ROOT, 'retrain-real'))
    ap.add_argument('--train-npz', default=os.path.join(ROOT, 'feats_big3_plain.npz'))
    ap.add_argument('--test-npz', default=os.path.join(ROOT, 'feats_say2_plain.npz'))
    ap.add_argument('--epochs', type=int, default=4)
    ap.add_argument('--sync-only', action='store_true')
    args = ap.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    key = subprocess.check_output([
        'az', 'storage', 'account', 'keys', 'list',
        '-n', args.account, '-g', args.rg, '--query', '[0].value', '-o', 'tsv',
    ]).decode().strip()

    subprocess.run([
        'az', 'storage', 'blob', 'download-batch',
        '--account-name', args.account, '--account-key', key,
        '--source', args.container, '--destination', args.out_dir,
    ], check=True)

    rows = []
    for dirpath, _, files in os.walk(args.out_dir):
        for fn in sorted(files):
            if not fn.endswith('.json'):
                continue
            wav = os.path.join(dirpath, fn[:-5] + '.wav')
            if not os.path.exists(wav):
                continue
            meta = json.load(open(os.path.join(dirpath, fn)))
            rows.append((wav, meta['consonant'], meta['vowel'], f"real-{meta.get('confidence', 'x')}"))

    csv_path = os.path.join(args.out_dir, 'extra_real.csv')
    with open(csv_path, 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['path', 'consonant', 'vowel', 'voice'])
        w.writerows(rows)

    print(f'Synced {len(rows)} teacher-labeled clips -> {csv_path}')
    if args.sync_only or len(rows) < 20:
        if len(rows) < 20:
            print('Fewer than 20 clips collected so far; skipping finetune run.')
        return

    subprocess.run([
        'python', os.path.join(ROOT, 'finetune.py'),
        '--train', args.train_npz,
        '--test', args.test_npz,
        '--root', ROOT,
        '--extra-csv', csv_path,
        '--epochs', str(args.epochs),
    ], check=True)


if __name__ == '__main__':
    main()
