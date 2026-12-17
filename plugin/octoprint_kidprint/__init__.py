import json
import os
import re

import flask
import octoprint.plugin
from octoprint.access.permissions import Permissions

ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
STATIC = os.path.join(os.path.dirname(__file__), "static", "app")


class KidPrintPlugin(
    octoprint.plugin.BlueprintPlugin,
    octoprint.plugin.TemplatePlugin,
):
    # The app page itself is open on the home network so a kid can launch it
    # without an OctoPrint login. Project data needs an API key (checked below).
    def is_blueprint_protected(self):
        return False

    def is_blueprint_csrf_protected(self):
        return True

    def is_template_autoescaped(self):
        return True

    def get_template_configs(self):
        return [dict(type="navbar", custom_bindings=False)]

    # ---- the app ----
    @octoprint.plugin.BlueprintPlugin.route("/", methods=["GET"])
    def index(self):
        resp = flask.send_from_directory(STATIC, "index.html")
        resp.headers["Cache-Control"] = "no-cache"
        return resp

    @octoprint.plugin.BlueprintPlugin.route("/<path:name>", methods=["GET"])
    def asset(self, name):
        if name not in ("icon-180.png", "icon-512.png", "manifest.webmanifest"):
            flask.abort(404)
        return flask.send_from_directory(STATIC, name)

    # ---- project storage on the Pi ----
    def _dir(self, kind):
        d = os.path.join(self.get_plugin_data_folder(), kind)
        os.makedirs(d, exist_ok=True)
        return d

    def _check(self, ident=None):
        if not Permissions.FILES_UPLOAD.can():
            flask.abort(403)
        if ident is not None and not ID_RE.match(ident):
            flask.abort(400)

    @octoprint.plugin.BlueprintPlugin.route("/data/projects", methods=["GET"])
    def list_projects(self):
        self._check()
        out = []
        d = self._dir("projects")
        for f in sorted(os.listdir(d)):
            if f.endswith(".json"):
                try:
                    with open(os.path.join(d, f), encoding="utf-8") as fh:
                        out.append(json.load(fh))
                except Exception:
                    self._logger.exception("Could not read project %s", f)
        return flask.jsonify(out)

    @octoprint.plugin.BlueprintPlugin.route("/data/projects/<ident>", methods=["PUT"])
    def put_project(self, ident):
        self._check(ident)
        data = flask.request.get_json(silent=True)
        if not isinstance(data, dict) or data.get("id") != ident:
            flask.abort(400)
        self._write(os.path.join(self._dir("projects"), ident + ".json"), data)
        return flask.jsonify(dict(ok=True))

    @octoprint.plugin.BlueprintPlugin.route("/data/projects/<ident>", methods=["DELETE"])
    def delete_project(self, ident):
        self._check(ident)
        p = os.path.join(self._dir("projects"), ident + ".json")
        if os.path.exists(p):
            os.remove(p)
        return flask.jsonify(dict(ok=True))

    @octoprint.plugin.BlueprintPlugin.route("/data/meshes/<ident>", methods=["GET"])
    def get_mesh(self, ident):
        self._check(ident)
        p = os.path.join(self._dir("meshes"), ident + ".json")
        if not os.path.exists(p):
            flask.abort(404)
        return flask.send_file(p, mimetype="application/json")

    @octoprint.plugin.BlueprintPlugin.route("/data/meshes/<ident>", methods=["PUT"])
    def put_mesh(self, ident):
        self._check(ident)
        data = flask.request.get_json(silent=True)
        if not isinstance(data, dict):
            flask.abort(400)
        self._write(os.path.join(self._dir("meshes"), ident + ".json"), data)
        return flask.jsonify(dict(ok=True))

    def _write(self, path, data):
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(data, fh)
        os.replace(tmp, path)


def _bodysize(current_max_body_sizes, *args, **kwargs):
    # project files carry a small picture; imported STL models can be a few MB
    return [
        ("PUT", r"/data/projects/.*", 5 * 1024 * 1024),
        ("PUT", r"/data/meshes/.*", 60 * 1024 * 1024),
    ]


__plugin_name__ = "KidPrint Studio"
__plugin_pythoncompat__ = ">=3.7,<4"
__plugin_implementation__ = KidPrintPlugin()
__plugin_hooks__ = {"octoprint.server.http.bodysize": _bodysize}
