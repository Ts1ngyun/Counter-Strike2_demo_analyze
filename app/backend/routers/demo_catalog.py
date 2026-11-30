import subprocess
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from ..core.pipeline import validated_config
from ..services.demo_catalog import pick_directory

router = APIRouter(prefix='/api/demo-catalog')


class Folders(BaseModel):
    paths: list[str]


@router.get('')
def status(request: Request):
    return request.app.state.catalog.status()


@router.get('/summary')
def summary(request: Request):
    return request.app.state.catalog.summary()


@router.post('/folders')
def add(request: Request, selection: Folders):
    try:
        request.app.state.catalog.change_roots(selection.paths)
    except (ValueError, OSError) as exc:
        raise HTTPException(400, str(exc)) from exc
    return status(request)


@router.post('/choose')
def choose(request: Request):
    catalog = request.app.state.catalog
    if not catalog.picker.acquire(blocking=False):
        raise HTTPException(409, '目录选择器已打开')
    try:
        path = pick_directory()
        if path:
            catalog.change_roots([path])
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        raise HTTPException(400, str(exc)) from exc
    finally:
        catalog.picker.release()
    return status(request)


@router.post('/remove')
def remove(request: Request, selection: Folders):
    try:
        request.app.state.catalog.change_roots(selection.paths, remove=True)
    except (ValueError, OSError) as exc:
        raise HTTPException(409, str(exc)) from exc
    return status(request)


@router.post('/refresh')
def refresh(request: Request):
    request.app.state.catalog.refresh()
    return status(request)


@router.post('/select/{digest}')
def select(request: Request, digest: str, config: dict):
    try:
        cfg = validated_config(config)
    except Exception as exc:
        raise HTTPException(422, str(exc)) from exc
    try:
        return request.app.state.catalog.enqueue(digest, cfg)
    except (ValueError, OSError) as exc:
        raise HTTPException(409, str(exc)) from exc
