import alpine from '../assets/os/alpine.svg';
import android from '../assets/os/android.svg';
import arch from '../assets/os/arch.svg';
import centos from '../assets/os/centos.svg';
import debian from '../assets/os/debian.svg';
import fedora from '../assets/os/fedora.svg';
import ios from '../assets/os/ios.svg';
import kali from '../assets/os/kali.svg';
import linux from '../assets/os/linux.svg';
import linuxmint from '../assets/os/linuxmint.svg';
import macos from '../assets/os/macos.svg';
import manjaro from '../assets/os/manjaro.svg';
import nixos from '../assets/os/nixos.svg';
import opensuse from '../assets/os/opensuse.svg';
import pop from '../assets/os/pop.svg';
import rhel from '../assets/os/rhel.svg';
import rocky from '../assets/os/rocky.svg';
import ubuntu from '../assets/os/ubuntu.svg';
import windows from '../assets/os/windows.svg';
import type { MachineIconKey } from '../lib/machineIcon';

const ICONS: Record<Exclude<MachineIconKey, 'unknown'>, string> = {
  ubuntu,
  debian,
  fedora,
  arch,
  alpine,
  opensuse,
  linuxmint,
  pop,
  manjaro,
  rocky,
  centos,
  rhel,
  kali,
  nixos,
  linux,
  windows,
  macos,
  android,
  ios,
};

export function MachineIcon({
  icon,
  letter,
  className = 'w-6 h-6',
}: {
  icon: MachineIconKey;
  letter: string;
  className?: string;
}) {
  if (icon === 'unknown') {
    return (
      <span
        className={`${className} machine-icon rounded-full bg-[var(--surface-2)] border border-[var(--rule)] flex items-center justify-center text-[10px] font-semibold`}
      >
        {letter}
      </span>
    );
  }
  return <img src={ICONS[icon]} alt="" className={`${className} machine-icon rounded-full`} />;
}
