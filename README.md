# G-Wolves Headless Proxy

## Preamble

The issue with g-wolves is that currently most up to date way to configure their mice is through web-ui, having to backport their software is not a wise choice.

Hence for isolated environments with no Internet (NAT) the best solution is to proxy the page along with js.

## Solution

This is a simple thin single source client that simply forwards https://mouse.xyz page along with all the scripts needed for the clients have the ability to make use of `navigator.hid` inside VMs with no internet (NAT). 

## Install & Run Steps

### Dependencies

- `node >= 24.1.0` (might work with learlierower versions)
- `npm >= 11.3.0` (might work with earlier versions)

### Running the proxy

1. `git clone https://github.com/fruitybagel/gwolves-proxy.git`
2. `cd gwolves-proxy`
3. `npx playwright install`
4. `npm i`
5. `node main.js` (Listens on `0.0.0.0:8080`)

### Accessing proxy for windows & edge

1. Download latest edge: https://www.microsoft.com/en-us/edge/business/download

2. Since the page is `http` you have to make sure these are set in `edge://flags`
    - Experimental Web Platform features: `Enabled`
    - Insecure origins treated as secure: `Enabled`
        - Add line with url to proxy url `http://192.168.123.123:8080` *(Any address)*

### Other platforms

Feel free to add.