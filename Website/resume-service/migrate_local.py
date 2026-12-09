"""Copy one verified account's saved SQLite resumes to PostgreSQL, never overwrite."""
import argparse
import json
import os
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from models import Document
from store import MODE, DATABASE_URL, connect, lock_owner


def copy_owned(source: Path, owner: str, apply: bool = False):
    owner = str(uuid.UUID(owner))
    if MODE != 'production' or not DATABASE_URL:
        raise ValueError('A production PostgreSQL connection is required.')
    with sqlite3.connect(source.resolve().as_uri()+'?mode=ro', uri=True) as local:
        local.row_factory = sqlite3.Row
        documents = local.execute('SELECT * FROM documents WHERE owner=? ORDER BY updated,id', ('user:'+owner,)).fetchall()
        for document in documents:
            Document.model_validate_json(document['body'])
    with connect() as db:
        lock_owner(db, owner)
        new = []
        for document in documents:
            existing = db.execute('SELECT owner FROM documents WHERE id=?', (document['id'],)).fetchone()
            if existing and str(existing['owner']) != owner:
                raise ValueError('Document ID belongs to another account; import cancelled.')
            if not existing:
                new.append(document)
        count = db.execute('SELECT count(*) AS count FROM documents WHERE owner=?', (owner,)).fetchone()['count']
        if count + len(new) > int(os.environ.get('RESUME_DOCUMENT_LIMIT', '50')):
            raise ValueError('Import would exceed the account document limit.')
        if apply:
            for document in new:
                updated = datetime.fromisoformat(document['updated']).replace(tzinfo=timezone.utc)
                db.execute('INSERT INTO documents(id,owner,revision,body,updated) VALUES(?,?,?,?,?)',
                           (document['id'], owner, document['revision'], document['body'], updated))
    return {'source_documents': len(documents), 'new_documents': len(new),
            'existing_documents_preserved': len(documents)-len(new), 'applied': apply}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--owner', required=True, help='Supabase user UUID verified against the signed-in account')
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    print(json.dumps(copy_owned(args.source, args.owner, args.apply)))
