from setuptools import find_packages, setup

package_name = 'apriltag_localiser'

setup(
    name=package_name,
    version='0.0.0',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages',
            ['resource/' + package_name]),
        ('share/' + package_name, ['package.xml']),
    ],
    install_requires=['setuptools'],
    zip_safe=True,
    maintainer='nova',
    maintainer_email='vihaanjagtap8@gmail.com',
    description='Apriltag localiser that gets the rover position and orientation using apriltags',
    license='TODO: License declaration',
    extras_require={
        'test': [
            'pytest',
        ],
    },
    entry_points={
        'console_scripts': [
            'transform_listener = apriltag_localiser.transform_listener:main',
            'static_transform_broadcaster = apriltag_localiser.static_transform_broadcaster:main',
        ],
    },
)
