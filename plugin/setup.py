# KidPrint Studio: an OctoPrint plugin that serves the kids' 3D design app
# at http://<pi>/plugin/kidprint/ and keeps project backups on the Pi.
from setuptools import setup

setup(
    name="OctoPrint-KidPrint",
    version="1.0.0",
    description="Kid-friendly 3D design studio and slicer for the Sovol SV06, served by OctoPrint",
    author="KidPrint",
    license="MIT",
    packages=["octoprint_kidprint"],
    include_package_data=True,
    package_data={"octoprint_kidprint": ["static/app/*", "templates/*"]},
    zip_safe=False,
    python_requires=">=3.7,<4",
    entry_points={"octoprint.plugin": ["kidprint = octoprint_kidprint"]},
)
