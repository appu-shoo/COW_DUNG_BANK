param location string = 'centralindia'
param appName string = 'dcdb-api-${uniqueString(resourceGroup().id)}'

resource env 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: '${appName}-env'
  location: location
  properties: {}
}

resource app 'Microsoft.App/containerApps@2024-03-01' = {
  name: appName
  location: location
  properties: {
    managedEnvironmentId: env.id
    configuration: { ingress: { external: true, targetPort: 4000 } }
    template: { containers: [{ name: 'api', image: 'mcr.microsoft.com/azuredocs/containerapps-helloworld:latest', resources: { cpu: json('0.25'), memory: '0.5Gi' } }] }
  }
}

output publicUrl string = 'https://${app.properties.configuration.ingress.fqdn}'
