
from __future__ import annotations

from pathlib import Path
from xml.etree import ElementTree as ET

import pytest

from sarap_engine.constants import EngineError, ErrorCode
from sarap_engine.domain.algo_profile import load_default_profile
from sarap_engine.domain.pilot import PilotConfig
from sarap_engine.domain.scene import SceneMeta
from sarap_engine.plugins.base import PluginContext
from sarap_engine.plugins.pie_sar.plugin import PieSarPlugin
from sarap_engine.plugins.snap.plugin import SnapPlugin
from sarap_engine.plugins.snap.runner import (
    find_gpt,
    graph_variables,
    render_graph,
    should_apply_border_noise,
)

# SNAP 10.0.0 operator parameter keys accepted in GPT graph XML.
# Terrain-Correction is RangeDopplerGeocodingOp; "mask out areas with no elevation"
# is nodataValueAtSea. maskOutAreaWithoutElevation belongs to Back-Geocoding.
SNAP10_GRAPH_PARAMS = {
    "Read": {"file", "formatName", "sourceBands", "sourceMasks", "pixelRegion", "geometryRegion", "useAdvancedOptions", "copyMetadata"},
    "Subset": {
        "sourceBands",
        "tiePointGrids",
        "tiePointGridNames",
        "region",
        "referenceBand",
        "geoRegion",
        "subSamplingX",
        "subSamplingY",
        "fullSwath",
        "copyMetadata",
    },
    "Apply-Orbit-File": {"orbitType", "polyDegree", "continueOnFail"},
    "Remove-GRD-Border-Noise": {"selectedPolarisations", "borderLimit", "trimThreshold"},
    "ThermalNoiseRemoval": {"selectedPolarisations", "removeThermalNoise", "outputNoise", "reIntroduceThermalNoise"},
    "Calibration": {
        "sourceBands",
        "auxFile",
        "externalAuxFile",
        "outputImageInComplex",
        "outputImageScaleInDb",
        "createGammaBand",
        "createBetaBand",
        "selectedPolarisations",
        "outputSigmaBand",
        "outputGammaBand",
        "outputBetaBand",
    },
    "Speckle-Filter": {
        "sourceBands",
        "filter",
        "filterSizeX",
        "filterSizeY",
        "dampingFactor",
        "estimateENL",
        "enl",
        "numLooksStr",
        "windowSize",
        "targetWindowSizeStr",
        "sigmaStr",
        "anSize",
    },
    "Terrain-Correction": {
        "sourceBands",
        "demName",
        "externalDEMFile",
        "externalDEMNoDataValue",
        "externalDEMApplyEGM",
        "demResamplingMethod",
        "imgResamplingMethod",
        "pixelSpacingInMeter",
        "pixelSpacingInDegree",
        "mapProjection",
        "alignToStandardGrid",
        "standardGridOriginX",
        "standardGridOriginY",
        "nodataValueAtSea",
        "saveDEM",
        "saveLatLon",
        "saveIncidenceAngleFromEllipsoid",
        "saveLocalIncidenceAngle",
        "saveProjectedLocalIncidenceAngle",
        "saveSelectedSourceBand",
        "saveLayoverShadowMask",
        "outputComplex",
        "applyRadiometricNormalization",
        "saveSigmaNought",
        "saveGammaNought",
        "saveBetaNought",
        "incidenceAngleForSigma0",
        "incidenceAngleForGamma0",
        "auxFile",
        "externalAuxFile",
    },
    "LinearToFromdB": {"sourceBands"},
    "Write": {"file", "formatName", "deleteOutputOnFailure", "writeEntireTileRows", "clearCacheAfterRowWrite"},
}

_REPO_ROOT = Path(__file__).resolve().parents[2]
_SPEC_GRAPH = _REPO_ROOT / "docs" / "specs" / "s1_grd_flood_v1.xml.j2"
_SPEC_MD = _REPO_ROOT / "docs" / "specs" / "SARAP-v1-flood-product-spec.md"
_ENGINE_GRAPH = (
    Path(__file__).resolve().parents[1]
    / "sarap_engine"
    / "plugins"
    / "snap"
    / "graphs"
    / "s1_grd_flood_v1.xml.j2"
)


def _ctx(tmp_path, *, polarizations=None, input_uri=None) -> PluginContext:
    return PluginContext(
        job_id="j",
        work_dir=tmp_path,
        scene=SceneMeta(
            scene_id="s",
            polarizations=polarizations or ["VV", "VH"],
            input_uri=input_uri,
            ipf_version="3.80",
        ),
        pilot=PilotConfig.example(),
        profile=load_default_profile(),
        execution_mode="snap",
    )


def test_pie_sar_validate_and_run_not_implemented(tmp_path):
    plugin = PieSarPlugin()
    with pytest.raises(EngineError) as exc:
        plugin.validate(_ctx(tmp_path))
    assert exc.value.code == ErrorCode.PLUGIN_NOT_IMPLEMENTED
    assert "尚未实现" in exc.value.message
    assert exc.value.retryable is False
    with pytest.raises(EngineError) as exc:
        plugin.run(_ctx(tmp_path))
    assert exc.value.code == ErrorCode.PLUGIN_NOT_IMPLEMENTED


def test_snap_without_gpt_fails_clearly_and_does_not_fallback(tmp_path, monkeypatch):
    plugin = SnapPlugin(gpt_binary="gpt-definitely-missing-binary")
    ctx = _ctx(tmp_path, input_uri=str(tmp_path / "missing.SAFE"))
    # 即使造一个输入路径，没有 gpt 也应明确失败
    (tmp_path / "scene.bin").write_bytes(b"x")
    ctx = _ctx(tmp_path, input_uri=str(tmp_path / "scene.bin"))
    with pytest.raises(EngineError) as exc:
        plugin.validate(ctx)
    assert exc.value.code == ErrorCode.GPT_NOT_FOUND
    assert "不会改走 mock" in exc.value.message
    assert exc.value.retryable is False
    with pytest.raises(EngineError) as exc:
        plugin.run(ctx)
    assert exc.value.code == ErrorCode.GPT_NOT_FOUND
    # 确认环境本身也没有叫 gpt 的可执行文件，避免误走
    assert find_gpt("gpt-definitely-missing-binary") is None


def test_border_noise_wired_only_when_needed():
    profile = load_default_profile()
    vars_ = graph_variables(
        input_uri="/data/in.SAFE",
        output_uri="/data/out.tif",
        aoi_wkt="POLYGON((0 0,1 0,1 1,0 1,0 0))",
        profile=profile,
        map_projection="EPSG:4548",
        grid_origin_x=0,
        grid_origin_y=0,
        polarizations=["VV", "VH"],
    )
    xml_on = render_graph(vars_, apply_border_noise=True)
    xml_off = render_graph(vars_, apply_border_noise=False)
    assert "Remove-GRD-Border-Noise" in xml_on
    assert 'refid="Remove-GRD-Border-Noise"' in xml_on
    assert "Remove-GRD-Border-Noise" not in xml_off
    assert "${input}" not in xml_on  # 已渲染，无绝对写死模板残留变量
    assert "/data/in.SAFE" in xml_on
    assert should_apply_border_noise("3.9") is True
    assert should_apply_border_noise("3.10") is False
    assert should_apply_border_noise("3.80") is False
    assert should_apply_border_noise("3.80", force=True) is True


def _flood_graph_vars(*, mask_sea_nodata: bool = False):
    profile = load_default_profile().apply_overrides({"mask_sea_nodata": mask_sea_nodata})
    return graph_variables(
        input_uri="/data/in.SAFE",
        output_uri="/data/out.tif",
        aoi_wkt="POLYGON((0 0,1 0,1 1,0 1,0 0))",
        profile=profile,
        map_projection="EPSG:4548",
        grid_origin_x=0,
        grid_origin_y=0,
        polarizations=["VV", "VH"],
    )


def _assert_snap10_graph_params(xml_text: str) -> ET.Element:
    root = ET.fromstring(xml_text)
    assert root.tag == "graph"
    for node in root.findall("node"):
        operator = (node.findtext("operator") or "").strip()
        allowed = SNAP10_GRAPH_PARAMS[operator]
        params = node.find("parameters")
        assert params is not None, operator
        names = {child.tag for child in list(params)}
        unknown = names - allowed
        assert not unknown, f"{operator} has parameters SNAP 10.0.0 rejects: {sorted(unknown)}"
    return root


def test_rendered_flood_graph_parses_and_uses_snap10_parameter_names():
    xml_on = render_graph(_flood_graph_vars(), apply_border_noise=True)
    xml_off = render_graph(_flood_graph_vars(mask_sea_nodata=True), apply_border_noise=False)
    root_on = _assert_snap10_graph_params(xml_on)
    root_off = _assert_snap10_graph_params(xml_off)

    assert "maskOutAreaWithoutElevation" not in xml_on
    assert "maskOutAreaWithoutElevation" not in xml_off

    tc_on = next(node for node in root_on.findall("node") if node.get("id") == "Terrain-Correction")
    tc_off = next(node for node in root_off.findall("node") if node.get("id") == "Terrain-Correction")
    assert tc_on.findtext("operator") == "Terrain-Correction"
    assert tc_on.find("parameters/nodataValueAtSea").text == "false"
    assert tc_off.find("parameters/nodataValueAtSea").text == "true"
    assert tc_on.find("parameters/saveDEM").text == "true"
    assert tc_on.find("parameters/pixelSpacingInMeter").text == "10.0"


def test_flood_graph_templates_and_spec_omit_rejected_snap10_parameter():
    for path in (_ENGINE_GRAPH, _SPEC_GRAPH, _SPEC_MD):
        text = path.read_text(encoding="utf-8")
        assert "maskOutAreaWithoutElevation" not in text, path
        assert "nodataValueAtSea" in text, path
